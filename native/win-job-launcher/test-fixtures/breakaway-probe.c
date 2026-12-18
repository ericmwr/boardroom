/*
 * breakaway-probe.exe: TEST FIXTURE ONLY (Assignment 004A, W9 and W13;
 * rewritten in 004A.3, correction C-4, for W9a and W9b).
 *
 * Never used by Boardroom's launch path. The fake provider starts it inside
 * an attempt's job to collect evidence. It prints one JSON line on stdout.
 * Every process it creates is a copy of itself in "--child" mode, which only
 * waits for a bounded time (at most 20 seconds) and exits. Nothing here
 * opens, signals or ends another process.
 *
 *   breakaway-probe.exe --direct --hold-ms N        (W9a)
 *     Meant to run with Boardroom's job as its IMMEDIATE job (the fake
 *     provider starts it detached, so Node does not put it in its own nested
 *     job). It first asks for a child with CREATE_BREAKAWAY_FROM_JOB, which
 *     must fail with access denied (5). It then creates the same child the
 *     same way but without that flag (the control), which must succeed. It
 *     reports both, then stays alive itself for N ms, so that it and the
 *     control child are job members when Boardroom stops the attempt.
 *
 *   breakaway-probe.exe --nested --hold-ms N        (W9b)
 *     Meant to run inside Node's own job (libuv creates it with
 *     JOB_OBJECT_LIMIT_BREAKAWAY_OK), which is nested inside Boardroom's job.
 *     It asks for a child with CREATE_BREAKAWAY_FROM_JOB. Windows may allow
 *     this: the child leaves the jobs that permit breakaway and stays in the
 *     first job up the chain that does not (Boardroom's). Creation success is
 *     therefore NOT evidence either way. The probe reports the child's PID,
 *     and exits; the child stays alive for N ms, so Boardroom's job member
 *     list at Stop shows which job it is in.
 *
 *   breakaway-probe.exe --job-handles               (W13)
 *     Counts handle values in this process that refer to a job object (by
 *     asking the kernel for job accounting through each candidate handle
 *     value). Any inherited job handle would be counted.
 *
 * "inSomeJob" is IsProcessInJob(process, NULL): membership of SOME job, not
 * of Boardroom's job. Only Boardroom's own member list (read through its job
 * handle by the launcher) shows membership of Boardroom's job.
 *
 * Built without the C runtime (kernel32 only), like the launcher.
 */
#define WIN32_LEAN_AND_MEAN
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#include <windows.h>

void *memset(void *dst, int c, SIZE_T n);
void *memset(void *dst, int c, SIZE_T n) {
  volatile unsigned char *d = (volatile unsigned char *)dst;
  while (n-- > 0) *d++ = (unsigned char)c;
  return dst;
}

static void out(const char *s) {
  DWORD n = 0;
  while (s[n] != '\0') n++;
  DWORD w = 0;
  WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), s, n, &w, NULL);
}

static void out_u(unsigned long v) {
  char tmp[16];
  char o[16];
  int i = 0, j = 0;
  do {
    tmp[i++] = (char)('0' + (v % 10u));
    v /= 10u;
  } while (v != 0u && i < 15);
  while (i > 0) o[j++] = tmp[--i];
  o[j] = '\0';
  out(o);
}

static BOOL has_arg(const WCHAR *cl, const WCHAR *arg) {
  for (const WCHAR *p = cl; *p != L'\0'; p++) {
    const WCHAR *a = arg;
    const WCHAR *q = p;
    while (*a != L'\0' && *q == *a) {
      a++;
      q++;
    }
    if (*a == L'\0' && (*q == L'\0' || *q == L' ')) return TRUE;
  }
  return FALSE;
}

#define MAX_HOLD_MS 20000u

/* The decimal value after "--hold-ms ", capped at MAX_HOLD_MS; 0 if absent or malformed. */
static DWORD hold_ms_arg(const WCHAR *cl) {
  static const WCHAR key[] = L"--hold-ms ";
  for (const WCHAR *p = cl; *p != L'\0'; p++) {
    const WCHAR *a = key;
    const WCHAR *q = p;
    while (*a != L'\0' && *q == *a) {
      a++;
      q++;
    }
    if (*a != L'\0') continue;
    DWORD v = 0;
    int digits = 0;
    while (*q >= L'0' && *q <= L'9' && digits < 6) {
      v = v * 10u + (DWORD)(*q - L'0');
      q++;
      digits++;
    }
    if (digits == 0 || (*q != L'\0' && *q != L' ')) return 0;
    return v > MAX_HOLD_MS ? MAX_HOLD_MS : v;
  }
  return 0;
}

static void out_bool(BOOL b) { out(b ? "true" : "false"); }

typedef struct {
  BOOL created;
  DWORD win32;
  DWORD pid;
  BOOL child_in_some_job;
} ChildResult;

/* Creates "breakaway-probe.exe --child --hold-ms N" (a copy of this file), optionally asking for breakaway. */
static ChildResult create_child(const WCHAR *self, DWORD hold_ms, BOOL breakaway) {
  ChildResult r;
  r.created = FALSE;
  r.win32 = 0;
  r.pid = 0;
  r.child_in_some_job = FALSE;
  WCHAR cmd[64];
  static const WCHAR prefix[] = L"breakaway-probe.exe --child --hold-ms ";
  DWORD n = 0;
  while (prefix[n] != L'\0') {
    cmd[n] = prefix[n];
    n++;
  }
  WCHAR digits[8];
  int i = 0;
  DWORD v = hold_ms;
  do {
    digits[i++] = (WCHAR)(L'0' + (v % 10u));
    v /= 10u;
  } while (v != 0u && i < 7);
  while (i > 0) cmd[n++] = digits[--i];
  cmd[n] = L'\0';
  STARTUPINFOW si;
  memset(&si, 0, sizeof si);
  si.cb = sizeof si;
  PROCESS_INFORMATION pi;
  memset(&pi, 0, sizeof pi);
  DWORD flags = CREATE_NO_WINDOW | (breakaway ? CREATE_BREAKAWAY_FROM_JOB : 0u);
  r.created = CreateProcessW(self, cmd, NULL, NULL, FALSE, flags, NULL, NULL, &si, &pi);
  r.win32 = r.created ? 0 : GetLastError();
  if (r.created) {
    r.pid = pi.dwProcessId;
    IsProcessInJob(pi.hProcess, NULL, &r.child_in_some_job);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
  }
  return r;
}

static void out_child(const char *name, const ChildResult *c) {
  out(",\"");
  out(name);
  out("\":{\"created\":");
  out_bool(c->created);
  out(",\"win32\":");
  out_u(c->win32);
  out(",\"childPid\":");
  out_u(c->pid);
  out(",\"childInSomeJob\":");
  out_bool(c->child_in_some_job);
  out("}");
}

static BOOL module_path(WCHAR *self) {
  DWORD n = GetModuleFileNameW(NULL, self, MAX_PATH);
  if (n == 0 || n >= MAX_PATH) return FALSE;
  self[n] = L'\0';
  return TRUE;
}

/* W9a and W9b. */
static DWORD probe_breakaway(const WCHAR *cl, BOOL direct) {
  WCHAR self[MAX_PATH + 1];
  if (!module_path(self)) {
    out("{\"probe\":\"breakaway\",\"error\":\"module-path\"}\n");
    return 2;
  }
  DWORD hold = hold_ms_arg(cl);
  BOOL in_job = FALSE;
  IsProcessInJob(GetCurrentProcess(), NULL, &in_job);
  ChildResult b = create_child(self, hold, TRUE);
  ChildResult c = {FALSE, 0, 0, FALSE};
  if (direct) c = create_child(self, hold, FALSE);
  out(direct ? "{\"probe\":\"direct\"" : "{\"probe\":\"nested\"");
  out(",\"probePid\":");
  out_u(GetCurrentProcessId());
  out(",\"inSomeJob\":");
  out_bool(in_job);
  out(",\"holdMs\":");
  out_u(hold);
  out_child("breakaway", &b);
  if (direct) out_child("control", &c);
  out("}\n");
  /* W9a: stay in the job until Stop, so this process is listed as a member. */
  if (direct) Sleep(hold);
  return 0;
}

static DWORD probe_job_handles(void) {
  BOOL in_job = FALSE;
  IsProcessInJob(GetCurrentProcess(), NULL, &in_job);
  unsigned long found = 0;
  for (ULONG_PTR v = 4; v <= 0x10000; v += 4) {
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION acct;
    if (QueryInformationJobObject((HANDLE)v, JobObjectBasicAccountingInformation, &acct, sizeof acct, NULL)) found++;
  }
  out("{\"probe\":\"job-handles\",\"inJob\":");
  out(in_job ? "true" : "false");
  out(",\"jobHandles\":");
  out_u(found);
  out("}\n");
  return 0;
}

void __stdcall probe_entry(void);
void __stdcall probe_entry(void) {
  const WCHAR *cl = GetCommandLineW();
  DWORD code;
  if (has_arg(cl, L"--child")) {
    Sleep(hold_ms_arg(cl));
    code = 0;
  } else if (has_arg(cl, L"--direct")) code = probe_breakaway(cl, TRUE);
  else if (has_arg(cl, L"--nested")) code = probe_breakaway(cl, FALSE);
  else if (has_arg(cl, L"--job-handles")) code = probe_job_handles();
  else {
    out("{\"probe\":\"usage\"}\n");
    code = 64;
  }
  ExitProcess(code);
}
