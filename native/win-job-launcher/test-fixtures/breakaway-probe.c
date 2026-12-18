/*
 * breakaway-probe.exe: TEST FIXTURE ONLY (Assignment 004A, W9 and W13).
 *
 * Never used by Boardroom's launch path. The fake provider starts it inside
 * an attempt's job to collect evidence, and it prints one JSON line on
 * stdout, then exits:
 *
 *   breakaway-probe.exe --breakaway
 *     Tries to start a copy of itself ("--child", which exits at once) with
 *     CREATE_BREAKAWAY_FROM_JOB. Inside a job without breakaway permission
 *     CreateProcess must fail (access denied). If it unexpectedly succeeds,
 *     the copy exits at once by itself and the result says so.
 *
 *   breakaway-probe.exe --job-handles
 *     Reports whether this process is in a job, and counts handle values in
 *     this process that refer to a job object (by asking the kernel for job
 *     accounting through each candidate handle value). Any inherited job
 *     handle would be counted. It never opens another process.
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

static DWORD probe_breakaway(void) {
  WCHAR self[MAX_PATH + 1];
  DWORD n = GetModuleFileNameW(NULL, self, MAX_PATH);
  if (n == 0 || n >= MAX_PATH) {
    out("{\"probe\":\"breakaway\",\"error\":\"module-path\"}\n");
    return 2;
  }
  self[n] = L'\0';
  WCHAR cmd[] = L"breakaway-probe.exe --child";
  STARTUPINFOW si;
  memset(&si, 0, sizeof si);
  si.cb = sizeof si;
  PROCESS_INFORMATION pi;
  memset(&pi, 0, sizeof pi);
  BOOL in_job = FALSE;
  IsProcessInJob(GetCurrentProcess(), NULL, &in_job);
  BOOL ok = CreateProcessW(self, cmd, NULL, NULL, FALSE, CREATE_BREAKAWAY_FROM_JOB | CREATE_NO_WINDOW, NULL, NULL, &si, &pi);
  DWORD err = ok ? 0 : GetLastError();
  out("{\"probe\":\"breakaway\",\"inJob\":");
  out(in_job ? "true" : "false");
  out(",\"created\":");
  out(ok ? "true" : "false");
  out(",\"win32\":");
  out_u(err);
  out("}\n");
  if (ok) {
    WaitForSingleObject(pi.hProcess, 5000);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
  }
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
  if (has_arg(cl, L"--child")) code = 0;
  else if (has_arg(cl, L"--breakaway")) code = probe_breakaway();
  else if (has_arg(cl, L"--job-handles")) code = probe_job_handles();
  else {
    out("{\"probe\":\"usage\"}\n");
    code = 64;
  }
  ExitProcess(code);
}
