/*
 * boardroom-job-launcher.exe: per-attempt Windows Job Object launcher.
 *
 * Boardroom (Assignment 004A, approved design 003A option B1).
 *
 * Boardroom starts this program instead of a provider CLI. The program:
 *   1. creates an unnamed, non-inheritable Job Object with
 *      KILL_ON_JOB_CLOSE and DIE_ON_UNHANDLED_EXCEPTION and no breakaway
 *      permission, and reads the limits back to verify them;
 *   2. creates the provider process suspended and already inside that job
 *      (PROC_THREAD_ATTRIBUTE_JOB_LIST), inheriting exactly its three
 *      standard handles (PROC_THREAD_ATTRIBUTE_HANDLE_LIST);
 *   3. verifies job membership (IsProcessInJob) before the provider runs a
 *      single instruction, reports "ready" on the control channel, and only
 *      then resumes the provider;
 *   4. terminates the whole job on request, on loss of the control channel,
 *      and (through kill-on-close) whenever this process ends for any reason.
 *
 * There is no code path that starts the provider outside the job. Any setup
 * failure ends the attempt (fail closed); a provider that was created but
 * not verified is terminated through its own process handle while still
 * suspended.
 *
 * Inputs: command-line arguments only (see PROTOCOL.md). The program reads
 * no environment values, opens no file, makes no network call and never
 * opens or terminates a process by PID. It reads and writes the standard
 * handles of nobody: stdin, stdout and stderr are handed to the provider
 * untouched. The control channel is C runtime file descriptor 3, passed by
 * Node.js/libuv through STARTUPINFO.lpReserved2.
 *
 * Built without the C runtime (only kernel32 is imported), so every helper
 * the program needs is defined below. See build.sh for the fixed build.
 */
#define WIN32_LEAN_AND_MEAN
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#include <windows.h>

#define LAUNCHER_VERSION "1.0.0"
#define PROTOCOL_VERSION 1

#ifdef BOARDROOM_LAUNCHER_FAULTS
#define LAUNCHER_VARIANT "faults"
#else
#define LAUNCHER_VARIANT "production"
#endif

/* Reserved exit codes (the provider's own code is used only when it ended by itself). */
#define EXIT_SETUP_FAILED 0xB0A10001u
#define EXIT_TERMINATED 0xB0A10002u
#define EXIT_NOT_EMPTY 0xB0A10003u
#define EXIT_PROTOCOL 0xB0A10004u
#define EXIT_USAGE 0xB0A10005u

#define TERMINATE_BOUND_MS 5000u
#define POLL_MS 20u
#define MAX_LINE 1024u
#define MAX_REPORTED_PIDS 64u
#define MAX_CMDLINE_CHARS 32766u
#define MAX_B64_CHARS 87400u
#define CONTROL_FD 3

/* ------------------------------------------------------------------------- */
/* Freestanding helpers (no C runtime).                                      */
/* ------------------------------------------------------------------------- */

/* The compiler may emit calls to these for structure initialization. */
void *memset(void *dst, int c, SIZE_T n);
void *memcpy(void *dst, const void *src, SIZE_T n);

void *memset(void *dst, int c, SIZE_T n) {
  volatile unsigned char *d = (volatile unsigned char *)dst;
  while (n-- > 0) *d++ = (unsigned char)c;
  return dst;
}

void *memcpy(void *dst, const void *src, SIZE_T n) {
  volatile unsigned char *d = (volatile unsigned char *)dst;
  const unsigned char *s = (const unsigned char *)src;
  while (n-- > 0) *d++ = *s++;
  return dst;
}

static BOOL str_eq(const char *a, const char *b) {
  SIZE_T i = 0;
  for (;;) {
    if (a[i] != b[i]) return FALSE;
    if (a[i] == '\0') return TRUE;
    i++;
  }
}

/* Bounded output buffer for one control message. Overflow marks it invalid. */
typedef struct {
  char data[MAX_LINE + 1];
  SIZE_T len;
  BOOL overflow;
} Line;

static void line_init(Line *l) {
  l->len = 0;
  l->overflow = FALSE;
  l->data[0] = '\0';
}

static void put_str(Line *l, const char *s) {
  while (*s != '\0') {
    if (l->len >= MAX_LINE) {
      l->overflow = TRUE;
      return;
    }
    l->data[l->len++] = *s++;
  }
  l->data[l->len] = '\0';
}

static void put_u64(Line *l, unsigned long long v) {
  char tmp[24];
  int i = 0;
  do {
    tmp[i++] = (char)('0' + (v % 10u));
    v /= 10u;
  } while (v != 0u && i < 23);
  char out[24];
  int j = 0;
  while (i > 0) out[j++] = tmp[--i];
  out[j] = '\0';
  put_str(l, out);
}

static void put_bool(Line *l, BOOL b) { put_str(l, b ? "true" : "false"); }

/* ------------------------------------------------------------------------- */
/* Control channel (C runtime fd 3, a pipe created by Node.js / libuv).      */
/* ------------------------------------------------------------------------- */

static HANDLE g_ctl = NULL;
static HANDLE g_io_event = NULL;
static BOOL g_ctl_ok = FALSE;

/*
 * Locate fd 3 in STARTUPINFO.lpReserved2, the C runtime handle-inheritance
 * buffer libuv fills for a child: int count; unsigned char flags[count];
 * HANDLE handles[count] (unaligned). Every field is bounds-checked.
 */
static HANDLE find_control_handle(void) {
  STARTUPINFOW si;
  memset(&si, 0, sizeof si);
  si.cb = sizeof si;
  GetStartupInfoW(&si);
  const unsigned char *buf = (const unsigned char *)si.lpReserved2;
  SIZE_T size = si.cbReserved2;
  if (buf == NULL || size < sizeof(int)) return NULL;
  int count = 0;
  memcpy(&count, buf, sizeof count);
  if (count <= CONTROL_FD || count > 256) return NULL;
  SIZE_T need = sizeof(int) + (SIZE_T)count * (1u + sizeof(HANDLE));
  if (size < need) return NULL;
  unsigned char flags = buf[sizeof(int) + CONTROL_FD];
  if ((flags & 0x01u) == 0u) return NULL; /* FOPEN */
  HANDLE h = NULL;
  memcpy(&h, buf + sizeof(int) + (SIZE_T)count + (SIZE_T)CONTROL_FD * sizeof(HANDLE), sizeof h);
  if (h == NULL || h == INVALID_HANDLE_VALUE) return NULL;
  if (GetFileType(h) != FILE_TYPE_PIPE) return NULL;
  return h;
}

/* Works for both synchronous and overlapped pipe handles. */
static BOOL ctl_io(BOOL write, void *buf, DWORD len, DWORD *done) {
  OVERLAPPED ov;
  memset(&ov, 0, sizeof ov);
  ov.hEvent = g_io_event;
  ResetEvent(g_io_event);
  BOOL ok = write ? WriteFile(g_ctl, buf, len, NULL, &ov) : ReadFile(g_ctl, buf, len, NULL, &ov);
  if (!ok && GetLastError() != ERROR_IO_PENDING) return FALSE;
  return GetOverlappedResult(g_ctl, &ov, done, TRUE);
}

static BOOL send_line(Line *l) {
  if (!g_ctl_ok || l->overflow) return FALSE;
  put_str(l, "\n");
  if (l->overflow) return FALSE;
  DWORD done = 0;
  if (!ctl_io(TRUE, l->data, (DWORD)l->len, &done) || done != (DWORD)l->len) {
    g_ctl_ok = FALSE;
    return FALSE;
  }
  return TRUE;
}

typedef enum { CTL_NONE, CTL_TERMINATE, CTL_EOF, CTL_PROTOCOL_ERROR } CtlEvent;

static char g_in[MAX_LINE + 1];
static SIZE_T g_in_len = 0;
static const char *g_term_reason = "none";
static const char *g_protocol_detail = "none";

/* Only these exact lines are accepted from Boardroom. */
static const char *const TERMINATE_LINES[] = {
    "{\"t\":\"terminate\",\"reason\":\"cancelled\"}",
    "{\"t\":\"terminate\",\"reason\":\"timed_out\"}",
    "{\"t\":\"terminate\",\"reason\":\"attempt-end\"}",
    "{\"t\":\"terminate\",\"reason\":\"shutdown\"}",
};
static const char *const TERMINATE_REASONS[] = {"cancelled", "timed_out", "attempt-end", "shutdown"};

/* Non-blocking: never leaves a read pending, so writes are never blocked by a read. */
static CtlEvent ctl_poll(void) {
  if (!g_ctl_ok) return CTL_EOF;
  for (;;) {
    DWORD avail = 0;
    if (!PeekNamedPipe(g_ctl, NULL, 0, NULL, &avail, NULL)) {
      g_ctl_ok = FALSE;
      return CTL_EOF; /* ERROR_BROKEN_PIPE: Boardroom closed the channel or ended */
    }
    if (avail == 0) return CTL_NONE;
    SIZE_T room = MAX_LINE - g_in_len;
    if (room == 0) {
      g_protocol_detail = "line-too-long";
      return CTL_PROTOCOL_ERROR;
    }
    DWORD want = avail < room ? avail : (DWORD)room;
    DWORD got = 0;
    if (!ctl_io(FALSE, g_in + g_in_len, want, &got) || got == 0) {
      g_ctl_ok = FALSE;
      return CTL_EOF;
    }
    g_in_len += got;
    /* Process complete lines. */
    for (;;) {
      SIZE_T nl = 0;
      while (nl < g_in_len && g_in[nl] != '\n') nl++;
      if (nl == g_in_len) break;
      SIZE_T end = nl;
      if (end > 0 && g_in[end - 1] == '\r') end--;
      g_in[end] = '\0';
      BOOL matched = FALSE;
      for (SIZE_T i = 0; i < sizeof TERMINATE_LINES / sizeof TERMINATE_LINES[0]; i++) {
        if (str_eq(g_in, TERMINATE_LINES[i])) {
          g_term_reason = TERMINATE_REASONS[i];
          matched = TRUE;
        }
      }
      SIZE_T rest = g_in_len - (nl + 1);
      for (SIZE_T i = 0; i < rest; i++) g_in[i] = g_in[nl + 1 + i];
      g_in_len = rest;
      if (!matched) {
        g_protocol_detail = "unknown-message";
        return CTL_PROTOCOL_ERROR;
      }
      return CTL_TERMINATE;
    }
  }
}

/* ------------------------------------------------------------------------- */
/* Argument parsing.                                                          */
/* ------------------------------------------------------------------------- */

typedef struct {
  const WCHAR *protocol;
  const WCHAR *app_b64;
  const WCHAR *cmd_b64;
  const WCHAR *attempt;
#ifdef BOARDROOM_LAUNCHER_FAULTS
  const WCHAR *fault;
#endif
} Args;

static BOOL wtok_eq(const WCHAR *tok, SIZE_T len, const char *lit) {
  SIZE_T i = 0;
  for (; i < len; i++) {
    if (lit[i] == '\0' || tok[i] != (WCHAR)(unsigned char)lit[i]) return FALSE;
  }
  return lit[i] == '\0';
}

/* Splits the launcher's own command line. Program name may be quoted; every
 * other token must be plain printable ASCII without quotes. Tokens are
 * NUL-terminated in place (the buffer is a private heap copy). */
static BOOL parse_args(WCHAR *cl, Args *a) {
  memset(a, 0, sizeof *a);
  WCHAR *p = cl;
  if (*p == L'"') {
    p++;
    while (*p != L'\0' && *p != L'"') p++;
    if (*p != L'"') return FALSE;
    p++;
  } else {
    while (*p != L'\0' && *p != L' ' && *p != L'\t') p++;
  }
  const WCHAR **slot = NULL;
  for (;;) {
    while (*p == L' ' || *p == L'\t') p++;
    if (*p == L'\0') break;
    WCHAR *tok = p;
    while (*p != L'\0' && *p != L' ' && *p != L'\t') {
      if (*p < 0x21 || *p > 0x7E || *p == L'"') return FALSE;
      p++;
    }
    SIZE_T len = (SIZE_T)(p - tok);
    if (*p != L'\0') *p++ = L'\0';
    if (slot != NULL) {
      if (*slot != NULL) return FALSE; /* duplicate option */
      *slot = tok;
      slot = NULL;
      continue;
    }
    if (wtok_eq(tok, len, "--protocol")) slot = &a->protocol;
    else if (wtok_eq(tok, len, "--app")) slot = &a->app_b64;
    else if (wtok_eq(tok, len, "--cmdline")) slot = &a->cmd_b64;
    else if (wtok_eq(tok, len, "--attempt")) slot = &a->attempt;
#ifdef BOARDROOM_LAUNCHER_FAULTS
    else if (wtok_eq(tok, len, "--fault")) slot = &a->fault;
#endif
    else return FALSE;
  }
  if (slot != NULL) return FALSE;
  return a->protocol != NULL && a->app_b64 != NULL && a->cmd_b64 != NULL && a->attempt != NULL;
}

static int b64url_value(WCHAR c) {
  if (c >= L'A' && c <= L'Z') return (int)(c - L'A');
  if (c >= L'a' && c <= L'z') return (int)(c - L'a') + 26;
  if (c >= L'0' && c <= L'9') return (int)(c - L'0') + 52;
  if (c == L'-') return 62;
  if (c == L'_') return 63;
  return -1;
}

/* Decodes unpadded base64url into a NUL-terminated UTF-16LE string on the heap.
 * Rejects bad characters, an odd byte count, embedded NUL and over-long input. */
static WCHAR *decode_utf16_b64url(const WCHAR *in, SIZE_T max_chars) {
  SIZE_T n = 0;
  while (in[n] != L'\0') {
    if (b64url_value(in[n]) < 0 || n > MAX_B64_CHARS) return NULL;
    n++;
  }
  if (n == 0 || n % 4 == 1) return NULL;
  SIZE_T bytes = (n / 4) * 3 + (n % 4 == 0 ? 0 : (n % 4) - 1);
  if (bytes % 2 != 0 || bytes / 2 > max_chars) return NULL;
  unsigned char *out = (unsigned char *)HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, bytes + 2);
  if (out == NULL) return NULL;
  SIZE_T o = 0;
  unsigned int acc = 0;
  int bits = 0;
  for (SIZE_T i = 0; i < n; i++) {
    acc = (acc << 6) | (unsigned int)b64url_value(in[i]);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (unsigned char)((acc >> bits) & 0xFFu);
    }
  }
  /* Unused trailing bits must be zero (canonical encoding). */
  if ((acc & ((1u << bits) - 1u)) != 0u || o != bytes) return NULL;
  WCHAR *w = (WCHAR *)out;
  SIZE_T chars = bytes / 2;
  for (SIZE_T i = 0; i < chars; i++) {
    if (w[i] == 0) return NULL;
  }
  w[chars] = 0;
  return w;
}

static BOOL is_absolute_app_path(const WCHAR *p) {
  BOOL drive = ((p[0] >= L'A' && p[0] <= L'Z') || (p[0] >= L'a' && p[0] <= L'z')) && p[1] == L':' && p[2] == L'\\';
  BOOL unc = p[0] == L'\\' && p[1] == L'\\';
  return drive || unc;
}

static BOOL valid_attempt_id(const WCHAR *s) {
  SIZE_T n = 0;
  for (; s[n] != L'\0'; n++) {
    WCHAR c = s[n];
    BOOL ok = (c >= L'A' && c <= L'Z') || (c >= L'a' && c <= L'z') || (c >= L'0' && c <= L'9') || c == L'-';
    if (!ok || n >= 64) return FALSE;
  }
  return n > 0;
}

/* ------------------------------------------------------------------------- */
/* Job helpers.                                                               */
/* ------------------------------------------------------------------------- */

static DWORD job_active(HANDLE job) {
  JOBOBJECT_BASIC_ACCOUNTING_INFORMATION acct;
  memset(&acct, 0, sizeof acct);
  if (!QueryInformationJobObject(job, JobObjectBasicAccountingInformation, &acct, sizeof acct, NULL)) return 0xFFFFFFFFu;
  return acct.ActiveProcesses;
}

typedef struct {
  JOBOBJECT_BASIC_PROCESS_ID_LIST head;
  ULONG_PTR more[MAX_REPORTED_PIDS];
} PidList;

static void put_job_pids(Line *l, HANDLE job) {
  static PidList list;
  memset(&list, 0, sizeof list);
  BOOL ok = QueryInformationJobObject(job, JobObjectBasicProcessIdList, &list, sizeof list, NULL);
  if (!ok && GetLastError() != ERROR_MORE_DATA) {
    put_str(l, ",\"pids\":[],\"pidsTotal\":null");
    return;
  }
  DWORD shown = list.head.NumberOfProcessIdsInList;
  if (shown > MAX_REPORTED_PIDS) shown = MAX_REPORTED_PIDS;
  put_str(l, ",\"pids\":[");
  for (DWORD i = 0; i < shown; i++) {
    if (i > 0) put_str(l, ",");
    put_u64(l, (unsigned long long)list.head.ProcessIdList[i]);
  }
  put_str(l, "],\"pidsTotal\":");
  put_u64(l, (unsigned long long)list.head.NumberOfAssignedProcesses);
}

static void send_setup_failed(const char *stage, DWORD win32, BOOL simulated) {
  Line l;
  line_init(&l);
  put_str(&l, "{\"t\":\"setup-failed\",\"stage\":\"");
  put_str(&l, stage);
  put_str(&l, "\",\"win32\":");
  put_u64(&l, win32);
  put_str(&l, ",\"simulated\":");
  put_bool(&l, simulated);
  put_str(&l, "}");
  send_line(&l);
}

#ifdef BOARDROOM_LAUNCHER_FAULTS
static const WCHAR *g_fault = NULL;
static BOOL fault(const char *name) {
  if (g_fault == NULL) return FALSE;
  SIZE_T n = 0;
  while (g_fault[n] != L'\0') n++;
  return wtok_eq(g_fault, n, name);
}
#else
#define fault(name) FALSE
#endif

/*
 * Reports the job's members, terminates the job, and polls the kernel's live
 * process count until it is zero or the bound passes. Returns the count left.
 */
static DWORD finish_job(HANDLE job, DWORD *active_before_out) {
  Line l;
  DWORD active_before = job_active(job);
  *active_before_out = active_before;
  line_init(&l);
  put_str(&l, "{\"t\":\"terminating\",\"reason\":\"");
  put_str(&l, g_term_reason);
  put_str(&l, "\",\"active\":");
  put_u64(&l, active_before);
  put_job_pids(&l, job);
  put_str(&l, "}");
  send_line(&l);

  DWORD t0 = GetTickCount();
  if (!fault("skip-terminate")) TerminateJobObject(job, EXIT_TERMINATED);
  DWORD active = job_active(job);
  while (active != 0 && GetTickCount() - t0 < TERMINATE_BOUND_MS) {
    Sleep(25);
    active = job_active(job);
  }
  DWORD ms = GetTickCount() - t0;
  line_init(&l);
  if (active == 0) {
    put_str(&l, "{\"t\":\"job-empty\",\"activeBefore\":");
    put_u64(&l, active_before);
  } else {
    put_str(&l, "{\"t\":\"job-not-empty\",\"active\":");
    put_u64(&l, active);
  }
  put_str(&l, ",\"ms\":");
  put_u64(&l, ms);
  put_str(&l, "}");
  send_line(&l);
  return active;
}

/* ------------------------------------------------------------------------- */
/* Main sequence.                                                             */
/* ------------------------------------------------------------------------- */

static DWORD run(void) {
  HANDLE heap = GetProcessHeap();

  /* Control channel first: without it nothing can be reported. */
  g_ctl = find_control_handle();
  if (g_ctl == NULL) return EXIT_USAGE;
  g_io_event = CreateEventW(NULL, TRUE, FALSE, NULL);
  if (g_io_event == NULL) return EXIT_USAGE;
  g_ctl_ok = TRUE;
  /* The provider must never inherit the control channel. */
  if (!SetHandleInformation(g_ctl, HANDLE_FLAG_INHERIT, 0)) {
    send_setup_failed("control-channel", GetLastError(), FALSE);
    return EXIT_SETUP_FAILED;
  }

  /* Arguments. */
  const WCHAR *raw = GetCommandLineW();
  SIZE_T rlen = 0;
  while (raw[rlen] != L'\0') rlen++;
  WCHAR *cl = (WCHAR *)HeapAlloc(heap, 0, (rlen + 1) * sizeof(WCHAR));
  if (cl == NULL) return EXIT_USAGE;
  memcpy(cl, raw, (rlen + 1) * sizeof(WCHAR));
  Args args;
  if (!parse_args(cl, &args) || !wtok_eq(args.protocol, 1, "1") || args.protocol[1] != L'\0' || !valid_attempt_id(args.attempt)) {
    send_setup_failed("arguments", 0, FALSE);
    return EXIT_USAGE;
  }
#ifdef BOARDROOM_LAUNCHER_FAULTS
  g_fault = args.fault;
#endif
  WCHAR *app = decode_utf16_b64url(args.app_b64, MAX_PATH * 128);
  WCHAR *cmdline = decode_utf16_b64url(args.cmd_b64, MAX_CMDLINE_CHARS);
  if (app == NULL || cmdline == NULL || !is_absolute_app_path(app)) {
    send_setup_failed("arguments", 0, FALSE);
    return EXIT_USAGE;
  }

  /* 1. Job: unnamed, non-inheritable (NULL security attributes). */
  HANDLE job = fault("fail-create-job") ? NULL : CreateJobObjectW(NULL, NULL);
  if (job == NULL) {
    send_setup_failed("create-job", fault("fail-create-job") ? 0 : GetLastError(), fault("fail-create-job"));
    return EXIT_SETUP_FAILED;
  }

  /* 2. Limits: kill on close, die on unhandled exception, no breakaway of any kind. */
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION lim;
  memset(&lim, 0, sizeof lim);
  lim.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
  if (fault("weaken-limits")) lim.BasicLimitInformation.LimitFlags |= JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
  if (fault("fail-set-limits") || !SetInformationJobObject(job, JobObjectExtendedLimitInformation, &lim, sizeof lim)) {
    send_setup_failed("set-limits", fault("fail-set-limits") ? 0 : GetLastError(), fault("fail-set-limits"));
    CloseHandle(job);
    return EXIT_SETUP_FAILED;
  }

  /* 3. Read the limits back and verify them exactly. */
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION check;
  memset(&check, 0, sizeof check);
  const DWORD required = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
  if (!QueryInformationJobObject(job, JobObjectExtendedLimitInformation, &check, sizeof check, NULL)) {
    send_setup_failed("verify-limits", GetLastError(), FALSE);
    CloseHandle(job);
    return EXIT_SETUP_FAILED;
  }
  if (check.BasicLimitInformation.LimitFlags != required) {
    send_setup_failed("verify-limits", 0, FALSE);
    CloseHandle(job);
    return EXIT_SETUP_FAILED;
  }

  /* 4. Standard handles: must be three pipes; made inheritable for the provider only. */
  HANDLE std_handles[3] = {GetStdHandle(STD_INPUT_HANDLE), GetStdHandle(STD_OUTPUT_HANDLE), GetStdHandle(STD_ERROR_HANDLE)};
  HANDLE inherit_list[3];
  SIZE_T inherit_count = 0;
  for (int i = 0; i < 3; i++) {
    HANDLE h = std_handles[i];
    if (h == NULL || h == INVALID_HANDLE_VALUE || GetFileType(h) != FILE_TYPE_PIPE || h == g_ctl) {
      send_setup_failed("stdio", 0, FALSE);
      CloseHandle(job);
      return EXIT_SETUP_FAILED;
    }
    if (!SetHandleInformation(h, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT)) {
      send_setup_failed("stdio", GetLastError(), FALSE);
      CloseHandle(job);
      return EXIT_SETUP_FAILED;
    }
    BOOL dup = FALSE;
    for (SIZE_T j = 0; j < inherit_count; j++) dup = dup || inherit_list[j] == h;
    if (!dup) inherit_list[inherit_count++] = h;
  }

  /* 5. Attribute list: JOB_LIST = [job], HANDLE_LIST = the standard handles. */
  SIZE_T attr_size = 0;
  InitializeProcThreadAttributeList(NULL, 2, 0, &attr_size);
  LPPROC_THREAD_ATTRIBUTE_LIST attrs = attr_size == 0 ? NULL : (LPPROC_THREAD_ATTRIBUTE_LIST)HeapAlloc(heap, HEAP_ZERO_MEMORY, attr_size);
  HANDLE job_list[1] = {job};
  if (fault("fail-attributes") || attrs == NULL || !InitializeProcThreadAttributeList(attrs, 2, 0, &attr_size) ||
      !UpdateProcThreadAttribute(attrs, 0, PROC_THREAD_ATTRIBUTE_JOB_LIST, job_list, sizeof job_list, NULL, NULL) ||
      !UpdateProcThreadAttribute(attrs, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, inherit_list, inherit_count * sizeof(HANDLE), NULL, NULL)) {
    send_setup_failed("attributes", fault("fail-attributes") ? 0 : GetLastError(), fault("fail-attributes"));
    CloseHandle(job);
    return EXIT_SETUP_FAILED;
  }

  /* 6. Create the provider: suspended, inside the job, std handles only. */
  STARTUPINFOEXW six;
  memset(&six, 0, sizeof six);
  six.StartupInfo.cb = sizeof six;
  six.StartupInfo.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
  six.StartupInfo.wShowWindow = SW_HIDE;
  six.StartupInfo.hStdInput = std_handles[0];
  six.StartupInfo.hStdOutput = std_handles[1];
  six.StartupInfo.hStdError = std_handles[2];
  six.lpAttributeList = attrs;
  PROCESS_INFORMATION pi;
  memset(&pi, 0, sizeof pi);
  /* No CREATE_NO_WINDOW: the provider shares this launcher's (windowless) console.
   * No CREATE_BREAKAWAY_FROM_JOB, no DETACHED_PROCESS. Environment and working
   * directory are this process's own (set by Boardroom). */
  DWORD flags = CREATE_SUSPENDED | CREATE_UNICODE_ENVIRONMENT | EXTENDED_STARTUPINFO_PRESENT;
  if (fault("fail-create-process") || !CreateProcessW(app, cmdline, NULL, NULL, TRUE, flags, NULL, NULL, &six.StartupInfo, &pi)) {
    send_setup_failed("create-process", fault("fail-create-process") ? 0 : GetLastError(), fault("fail-create-process"));
    CloseHandle(job);
    return EXIT_SETUP_FAILED;
  }
  DeleteProcThreadAttributeList(attrs);

  /* 7. Verify membership while the provider is still suspended. */
  BOOL in_job = FALSE;
  BOOL member_ok = IsProcessInJob(pi.hProcess, job, &in_job) && in_job && !fault("fail-membership");
  if (!member_ok) {
    DWORD err = GetLastError();
    /* Owned handle of a process that has not run: terminate it, then the job. */
    TerminateProcess(pi.hProcess, EXIT_SETUP_FAILED);
    TerminateJobObject(job, EXIT_SETUP_FAILED);
    WaitForSingleObject(pi.hProcess, TERMINATE_BOUND_MS);
    send_setup_failed("verify-membership", fault("fail-membership") ? 0 : err, fault("fail-membership"));
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    CloseHandle(job);
    return EXIT_SETUP_FAILED;
  }

  FILETIME created, exit_t, kernel_t, user_t;
  unsigned long long created_u = 0;
  if (GetProcessTimes(pi.hProcess, &created, &exit_t, &kernel_t, &user_t)) {
    created_u = ((unsigned long long)created.dwHighDateTime << 32) | created.dwLowDateTime;
  }
  BOOL launcher_in_job = FALSE;
  IsProcessInJob(GetCurrentProcess(), NULL, &launcher_in_job);

  if (fault("no-ready")) {
    /* Simulates a launcher that never reports: Boardroom must end it; kill-on-close ends the provider. */
    for (;;) {
      if (ctl_poll() == CTL_EOF) break;
      Sleep(POLL_MS);
    }
    return EXIT_PROTOCOL;
  }

  /* 8. Report ready; the provider runs only after the report was delivered. */
  Line l;
  line_init(&l);
  put_str(&l, "{\"t\":\"ready\",\"protocol\":1,\"v\":\"" LAUNCHER_VERSION "\",\"variant\":\"" LAUNCHER_VARIANT "\",\"attempt\":\"");
  for (SIZE_T i = 0; args.attempt[i] != L'\0'; i++) {
    char c[2] = {(char)args.attempt[i], '\0'};
    put_str(&l, c);
  }
  put_str(&l, "\",\"pid\":");
  put_u64(&l, pi.dwProcessId);
  put_str(&l, ",\"created\":");
  put_u64(&l, created_u);
  put_str(&l, ",\"limits\":\"kill-on-close,die-on-unhandled-exception,no-breakaway\",\"inJob\":true,\"launcherInJob\":");
  put_bool(&l, launcher_in_job);
  put_str(&l, "}");
  CtlEvent pending = ctl_poll();
  if (pending != CTL_NONE || !send_line(&l)) {
    /* Boardroom is gone, or asked to stop before the provider ran: never resume it. */
    if (pending == CTL_EOF || !g_ctl_ok) g_term_reason = "channel-closed";
    else if (pending == CTL_PROTOCOL_ERROR) g_term_reason = "protocol-error";
    DWORD before = 0;
    DWORD left = finish_job(job, &before);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    CloseHandle(job);
    return left != 0 ? EXIT_NOT_EMPTY : EXIT_TERMINATED;
  }
  if (ResumeThread(pi.hThread) == (DWORD)-1) {
    TerminateJobObject(job, EXIT_SETUP_FAILED);
    send_setup_failed("resume", GetLastError(), FALSE);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    CloseHandle(job);
    return EXIT_SETUP_FAILED;
  }
  CloseHandle(pi.hThread);

  /* 9. Monitor: provider exit, and the control channel. */
  BOOL provider_done = FALSE;
  DWORD provider_code = 0;
  CtlEvent ev = CTL_NONE;
  for (;;) {
    if (!provider_done) {
      if (WaitForSingleObject(pi.hProcess, POLL_MS) == WAIT_OBJECT_0) {
        provider_done = TRUE;
        if (!GetExitCodeProcess(pi.hProcess, &provider_code)) provider_code = EXIT_PROTOCOL;
        line_init(&l);
        put_str(&l, "{\"t\":\"exited\",\"code\":");
        put_u64(&l, provider_code);
        put_str(&l, ",\"active\":");
        put_u64(&l, job_active(job));
        put_str(&l, "}");
        send_line(&l);
      }
    } else {
      Sleep(POLL_MS);
    }
    ev = ctl_poll();
    if (ev != CTL_NONE) break;
  }

  if (ev == CTL_PROTOCOL_ERROR) {
    line_init(&l);
    put_str(&l, "{\"t\":\"protocol-error\",\"detail\":\"");
    put_str(&l, g_protocol_detail);
    put_str(&l, "\"}");
    send_line(&l);
    g_term_reason = "protocol-error";
  } else if (ev == CTL_EOF) {
    g_term_reason = "channel-closed";
  }

  if (fault("ignore-terminate") && ev == CTL_TERMINATE) {
    /* Simulates a hung launcher: Boardroom must end it; kill-on-close ends the job. */
    for (;;) Sleep(1000);
  }

  /* 10. Terminate the whole job and confirm it is empty. */
  DWORD active_before = 0;
  DWORD active = finish_job(job, &active_before);
  CloseHandle(pi.hProcess);
  /* Closing the only handle also triggers kill-on-close for anything left. */
  CloseHandle(job);
  if (active != 0) return EXIT_NOT_EMPTY;
  if (ev == CTL_PROTOCOL_ERROR) return EXIT_PROTOCOL;
  if (provider_done && active_before == 0) return provider_code;
  return EXIT_TERMINATED;
}

/* Entry point (no C runtime). */
void __stdcall launcher_entry(void);
void __stdcall launcher_entry(void) { ExitProcess(run()); }
