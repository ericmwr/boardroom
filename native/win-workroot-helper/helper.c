/*
 * boardroom-workroot.exe: native work-root creation helper
 * (Assignment 005B.3C, step S3.2; E-12 option A approved by Eric on
 * 2026-12-19; design: docs/milestones/005B.3A-S3-architecture-proposal.md
 * sections 4.3, 9.3, 9.4, 15.4 and 23; protocol: PROTOCOL.md).
 *
 * One binary, one write, one mode:
 *
 *   boardroom-workroot.exe create "<absolute path>"
 *
 * Its only file-system write is one CreateDirectoryW call that applies a
 * protected private descriptor in the creation itself
 *   O:<user>D:PAI(A;OICI;FA;;;<user>)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)
 * It never writes into the new folder, never deletes, never changes the
 * security, attributes or owner of an existing object, never creates
 * parents, never adopts an existing folder (CreateDirectoryW fails with
 * ERROR_ALREADY_EXISTS) and never removes the folder it created, even when
 * the verification through its handle fails.
 *
 * Sequence (the go-handshake H2 to H5, proposal section 23; protocol 2,
 * 005B.3C.1):
 *   1. parse the command line (strict shape; nothing else is read);
 *   2. report {"phase":"ready", pid, creationTime} on standard output;
 *   3. read standard input to its end, within the 5-second self-deadline,
 *      and accept exactly one complete authorization frame
 *      "go <n> <volumeSerial>:<fileId> ...\n" naming the ancestor chain the
 *      writer authorized (A-023-01, A-023-03); empty, partial, duplicate,
 *      trailing or oversize input, input left open past the deadline, or the
 *      deadline itself end the process WITHOUT any file-system operation;
 *   4. token checks (not elevated, medium integrity, no AppContainer, not
 *      impersonating, Administrators not enabled);
 *   5. lexical rules V1 to V3 again, GetFullPathNameW identity;
 *      test variant only: the native fixture boundary;
 *   6. open and pin every ancestor (list right, no FILE_SHARE_DELETE;
 *      008D, see PIN_ACCESS), refuse reparse
 *      points, non-directories, non-canonical final paths, non-NTFS or
 *      non-fixed volumes; record each ancestor's identity; while every
 *      handle is still held, refuse unless the pinned chain equals the
 *      authorized chain exactly (count, order, volume serial, file ID);
 *   7. deadline check again, then CreateDirectoryW(path, protected SD);
 *   8. open the new folder and verify through that handle only: type,
 *      final path, identity, creation time, owner, protected DACL, exactly
 *      the three entries, emptiness; read the descriptor back as SDDL;
 *   9. close every handle, write one result line, exit 0.
 *
 * Freestanding like the containment launcher: no C runtime, kernel32 and
 * advapi32 only, fixed buffers, bounds-checked copies, no heap allocation
 * of its own (ConvertSecurityDescriptorToStringSecurityDescriptorW
 * allocates its result, which is freed with LocalFree at once).
 *
 * The test-only variant (-DBOARDROOM_WORKROOT_TESTING) adds a fixed list of
 * fixture descriptors and four fault points, and independently refuses any
 * target that is not one of the three design R fixture shapes under the
 * user's Local application data folder (005B.3F.2), with only the private
 * descriptor for the run container and the case base and never a null DACL.
 * None of that code exists in the production binary.
 */
#include <windows.h>
#include <sddl.h>
#ifdef BOARDROOM_WORKROOT_TESTING
#include <shlobj.h>
#endif
#include <stddef.h>
#include <stdint.h>

#include "helper-pure.h"

/* ------------------------------------------------------------------------- */
/* Freestanding helpers (no C runtime).                                      */
/* ------------------------------------------------------------------------- */

/* The compiler may emit calls to these for structure initialization. */
void *memset(void *dst, int c, size_t n);
void *memcpy(void *dst, const void *src, size_t n);

void *memset(void *dst, int c, size_t n) {
  volatile unsigned char *d = (volatile unsigned char *)dst;
  while (n-- > 0) *d++ = (unsigned char)c;
  return dst;
}

void *memcpy(void *dst, const void *src, size_t n) {
  volatile unsigned char *d = (volatile unsigned char *)dst;
  const unsigned char *s = (const unsigned char *)src;
  while (n-- > 0) *d++ = *s++;
  return dst;
}

/* ------------------------------------------------------------------------- */
/* State. Every buffer is fixed; every handle is closed in cleanup().        */
/* ------------------------------------------------------------------------- */

#define POLL_MS 10u
#define SD_BUFFER_BYTES 4096u
#define DIR_BUFFER_BYTES 4096u
#define DIR_MAX_CALLS 64u
#define FINAL_PATH_UNITS 512u

static HANDLE g_out = INVALID_HANDLE_VALUE;
static HANDLE g_in = INVALID_HANDLE_VALUE;
static HANDLE g_anc[HP_MAX_COMPONENTS];
static size_t g_anc_count = 0;
static HANDLE g_new = INVALID_HANDLE_VALUE;

static uint16_t g_cmdline[HP_MAX_CMDLINE + 1u];
static HpArgs g_args;
static WCHAR g_path[HP_MAX_PATH + 1u];
static HpAncestor g_anc_id[HP_MAX_COMPONENTS];

/* SIDs: the token user, SYSTEM, Administrators (and, test variant only, Users and OWNER RIGHTS). */
static DWORD g_user_sid[SECURITY_MAX_SID_SIZE / sizeof(DWORD) + 1u];
static DWORD g_system_sid[SECURITY_MAX_SID_SIZE / sizeof(DWORD) + 1u];
static DWORD g_admins_sid[SECURITY_MAX_SID_SIZE / sizeof(DWORD) + 1u];
#ifdef BOARDROOM_WORKROOT_TESTING
static DWORD g_users_sid[SECURITY_MAX_SID_SIZE / sizeof(DWORD) + 1u];
static DWORD g_owner_rights_sid[SECURITY_MAX_SID_SIZE / sizeof(DWORD) + 1u];
#endif

static DWORD g_acl[256];                      /* 1 KiB ACL for the creation descriptor */
static DWORD g_sd_read[SD_BUFFER_BYTES / 4u]; /* descriptor read back through the handle */
static ULONGLONG g_dir[DIR_BUFFER_BYTES / 8u];/* directory listing buffer (8-byte aligned) */
static char g_sddl[HP_MAX_SDDL + 1u];
static HpLine g_line;

static BOOL is_ok(const char *v) { return v[0] == 'o' && v[1] == 'k' && v[2] == '\0'; }

static void close_handle(HANDLE *h) {
  if (*h != INVALID_HANDLE_VALUE && *h != NULL) CloseHandle(*h);
  *h = INVALID_HANDLE_VALUE;
}

/* Deterministic release: the new folder's handle first, then the ancestors, deepest first. */
static void cleanup(void) {
  close_handle(&g_new);
  while (g_anc_count > 0) {
    g_anc_count--;
    close_handle(&g_anc[g_anc_count]);
  }
}

static uint64_t ft64(FILETIME f) { return ((uint64_t)f.dwHighDateTime << 32) | (uint64_t)f.dwLowDateTime; }

static uint64_t now_ft(void) {
  FILETIME f;
  GetSystemTimeAsFileTime(&f);
  return ft64(f);
}

/* Writes the whole line (with its line feed) to standard output. */
static BOOL write_line(const HpLine *l) {
  if (l->overflow || l->len == 0) return FALSE;
  size_t done = 0;
  while (done < l->len) {
    DWORD n = 0;
    if (!WriteFile(g_out, l->data + done, (DWORD)(l->len - done), &n, NULL) || n == 0) return FALSE;
    done += n;
  }
  return TRUE;
}

static DWORD finish_refused(const char *reason, DWORD win32) {
  cleanup();
  hp_msg_refused(&g_line, reason, win32);
  return write_line(&g_line) ? HP_EXIT_RESULT : HP_EXIT_INTERNAL;
}

static DWORD finish_not_authorized(const char *reason) {
  cleanup();
  hp_msg_not_authorized(&g_line, reason);
  (void)write_line(&g_line);
  return HP_EXIT_NOT_AUTHORIZED;
}

/* ------------------------------------------------------------------------- */
/* H5: the authorization frame, read to end of input within the deadline.   */
/* ------------------------------------------------------------------------- */

typedef enum { GO_OK, GO_EOF, GO_INCOMPLETE, GO_MALFORMED, GO_INPUT_ERROR, GO_DEADLINE } GoResult;

static unsigned char g_auth_buf[HP_AUTH_MAX + 1u];
static HpAuth g_auth;

/*
 * Reads standard input until the writer closes it (end of input), then
 * classifies everything received as one frame. Input that stays open past
 * the self-deadline, or more than HP_AUTH_MAX bytes, never authorizes.
 */
static GoResult read_authorization(uint64_t created, ULONGLONG tick0) {
  size_t have = 0;
  for (;;) {
    if (!hp_within_deadline(created, now_ft()) || GetTickCount64() - tick0 > HP_DEADLINE_MS) return GO_DEADLINE;
    DWORD avail = 0;
    if (!PeekNamedPipe(g_in, NULL, 0, NULL, &avail, NULL)) {
      DWORD e = GetLastError();
      if (e == ERROR_BROKEN_PIPE || e == ERROR_PIPE_NOT_CONNECTED || e == ERROR_NO_DATA) break; /* end of input */
      return GO_INPUT_ERROR;
    }
    if (avail == 0) {
      Sleep(POLL_MS);
      continue;
    }
    /* Read at most one byte beyond the limit, so oversize input is seen. */
    DWORD want = (DWORD)(HP_AUTH_MAX + 1u - have);
    if (avail < want) want = avail;
    DWORD n = 0;
    if (want == 0 || !ReadFile(g_in, g_auth_buf + have, want, &n, NULL) || n == 0 || n > want) return GO_INPUT_ERROR;
    have += n;
    if (have > HP_AUTH_MAX) return GO_MALFORMED;
  }
  switch (hp_parse_auth(g_auth_buf, have, &g_auth)) {
  case HP_AUTH_OK:
    return GO_OK;
  case HP_AUTH_EMPTY:
    return GO_EOF;
  case HP_AUTH_INCOMPLETE:
    return GO_INCOMPLETE;
  default:
    return GO_MALFORMED;
  }
}

/* ------------------------------------------------------------------------- */
/* Token checks (G8, I-2). Any uncertainty refuses.                          */
/* ------------------------------------------------------------------------- */

static const char *check_token(void) {
  HANDLE t = NULL;
  if (OpenThreadToken(GetCurrentThread(), TOKEN_QUERY, TRUE, &t)) {
    CloseHandle(t);
    return "token-impersonating";
  }
  if (GetLastError() != ERROR_NO_TOKEN) return "token-uncertain";
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &t)) return "token-uncertain";
  const char *verdict = NULL;
  DWORD n = 0;

  TOKEN_ELEVATION el;
  memset(&el, 0, sizeof el);
  if (!GetTokenInformation(t, TokenElevation, &el, sizeof el, &n) || n != sizeof el) verdict = "token-uncertain";
  else if (el.TokenIsElevated != 0) verdict = "token-elevated";

  if (verdict == NULL) {
    union {
      TOKEN_MANDATORY_LABEL label;
      BYTE raw[256];
    } il;
    memset(&il, 0, sizeof il);
    if (!GetTokenInformation(t, TokenIntegrityLevel, &il, sizeof il, &n) || il.label.Label.Sid == NULL || !IsValidSid(il.label.Label.Sid)) {
      verdict = "token-uncertain";
    } else {
      UCHAR subs = *GetSidSubAuthorityCount(il.label.Label.Sid);
      if (subs == 0) verdict = "token-uncertain";
      else if (*GetSidSubAuthority(il.label.Label.Sid, (DWORD)subs - 1u) != SECURITY_MANDATORY_MEDIUM_RID) verdict = "token-integrity";
    }
  }

  if (verdict == NULL) {
    DWORD app = 1;
    if (!GetTokenInformation(t, TokenIsAppContainer, &app, sizeof app, &n) || n != sizeof app) verdict = "token-uncertain";
    else if (app != 0) verdict = "token-appcontainer";
  }

  if (verdict == NULL) {
    union {
      TOKEN_USER user;
      BYTE raw[256];
    } tu;
    memset(&tu, 0, sizeof tu);
    if (!GetTokenInformation(t, TokenUser, &tu, sizeof tu, &n) || tu.user.User.Sid == NULL || !IsValidSid(tu.user.User.Sid) ||
        !CopySid(sizeof g_user_sid, (PSID)g_user_sid, tu.user.User.Sid)) {
      verdict = "token-uncertain";
    }
  }
  CloseHandle(t);
  if (verdict != NULL) return verdict;

  DWORD sz = sizeof g_system_sid;
  if (!CreateWellKnownSid(WinLocalSystemSid, NULL, (PSID)g_system_sid, &sz)) return "token-uncertain";
  sz = sizeof g_admins_sid;
  if (!CreateWellKnownSid(WinBuiltinAdministratorsSid, NULL, (PSID)g_admins_sid, &sz)) return "token-uncertain";
#ifdef BOARDROOM_WORKROOT_TESTING
  sz = sizeof g_users_sid;
  if (!CreateWellKnownSid(WinBuiltinUsersSid, NULL, (PSID)g_users_sid, &sz)) return "token-uncertain";
  sz = sizeof g_owner_rights_sid;
  if (!CreateWellKnownSid(WinCreatorOwnerRightsSid, NULL, (PSID)g_owner_rights_sid, &sz)) return "token-uncertain";
#endif
  /* The user itself must not be SYSTEM or Administrators, and Administrators must not be enabled in the token. */
  if (EqualSid((PSID)g_user_sid, (PSID)g_system_sid) || EqualSid((PSID)g_user_sid, (PSID)g_admins_sid)) return "token-elevated";
  BOOL member = TRUE;
  if (!CheckTokenMembership(NULL, (PSID)g_admins_sid, &member)) return "token-uncertain";
  if (member) return "token-elevated";
  return NULL;
}

/* ------------------------------------------------------------------------- */
/* Paths.                                                                    */
/* ------------------------------------------------------------------------- */

/* Compares a GetFinalPathNameByHandleW result ("\\?\X:\...") with the expected text, case-insensitively. */
static BOOL final_path_is(HANDLE h, const WCHAR *expect, size_t elen) {
  WCHAR buf[FINAL_PATH_UNITS];
  DWORD n = GetFinalPathNameByHandleW(h, buf, FINAL_PATH_UNITS, FILE_NAME_NORMALIZED | VOLUME_NAME_DOS);
  if (n == 0 || n >= FINAL_PATH_UNITS || n < 4) return FALSE;
  if (buf[0] != L'\\' || buf[1] != L'\\' || buf[2] != L'?' || buf[3] != L'\\') return FALSE;
  if ((size_t)(n - 4u) != elen || elen > (size_t)0x7FFFFFFF) return FALSE;
  return CompareStringOrdinal(buf + 4, (int)elen, expect, (int)elen, TRUE) == CSTR_EQUAL;
}

/*
 * Access that takes part in Windows sharing checks (MS-FSA 2.1.5.1.2.2): a
 * handle holding none of these rights is ignored by them, whatever its
 * sharing mode says. DELETE and the write rights also take part, but the
 * helper never requests them.
 */
#define SHARE_CHECKED_ACCESS (FILE_READ_DATA | FILE_EXECUTE)
/*
 * Ancestor pins (N7; 008D, F-008D-1). FILE_LIST_DIRECTORY (the directory
 * name of FILE_READ_DATA) is what makes the missing FILE_SHARE_DELETE
 * effective; attributes and READ_CONTROL alone pin nothing (S3-W16, native
 * run D-20261222T160336Z). There is no fallback to a weaker access: an
 * ancestor that cannot be opened like this refuses the creation.
 */
#define PIN_ACCESS (FILE_LIST_DIRECTORY | FILE_READ_ATTRIBUTES | READ_CONTROL | SYNCHRONIZE)
_Static_assert((PIN_ACCESS & SHARE_CHECKED_ACCESS) != 0, "an ancestor pin must take part in sharing checks");

static HANDLE open_dir(const WCHAR *p, DWORD access) {
  /* No FILE_SHARE_DELETE: while a handle with SHARE_CHECKED_ACCESS is open, nobody can open the folder for DELETE (rename or removal). */
  return CreateFileW(p, access, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, NULL);
}

static const char *open_error_reason(DWORD e) {
  if (e == ERROR_FILE_NOT_FOUND || e == ERROR_PATH_NOT_FOUND) return "parent-missing";
  if (e == ERROR_ACCESS_DENIED) return "access-denied";
  return "os-error";
}

/* Opens and checks every ancestor from the drive root down to the parent; handles stay open (pinned). */
static const char *pin_ancestors(DWORD *win32) {
  size_t ends[HP_MAX_COMPONENTS];
  size_t count = hp_ancestor_ends(g_args.path, g_args.path_len, ends, HP_MAX_COMPONENTS);
  if (count == 0) return "path-not-canonical";
  for (size_t k = 0; k < count; k++) {
    WCHAR prefix[HP_MAX_PATH + 1u];
    size_t len = ends[k];
    if (len > HP_MAX_PATH) return "path-not-canonical";
    for (size_t i = 0; i < len; i++) prefix[i] = (WCHAR)g_args.path[i];
    prefix[len] = L'\0';
    HANDLE h = open_dir(prefix, PIN_ACCESS);
    if (h == INVALID_HANDLE_VALUE) {
      *win32 = GetLastError();
      return open_error_reason(*win32);
    }
    g_anc[g_anc_count++] = h;

    FILE_ATTRIBUTE_TAG_INFO tag;
    memset(&tag, 0, sizeof tag);
    if (!GetFileInformationByHandleEx(h, FileAttributeTagInfo, &tag, sizeof tag)) {
      *win32 = GetLastError();
      return "os-error";
    }
    if ((tag.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) != 0) return "ancestor-reparse";
    if ((tag.FileAttributes & FILE_ATTRIBUTE_DIRECTORY) == 0) return "ancestor-not-directory";
    if (!final_path_is(h, prefix, len)) return "path-not-canonical";

    BY_HANDLE_FILE_INFORMATION bi;
    memset(&bi, 0, sizeof bi);
    if (!GetFileInformationByHandle(h, &bi)) {
      *win32 = GetLastError();
      return "os-error";
    }
    g_anc_id[k].volume_serial = bi.dwVolumeSerialNumber;
    g_anc_id[k].file_id = ((uint64_t)bi.nFileIndexHigh << 32) | (uint64_t)bi.nFileIndexLow;
    if (g_anc_id[k].volume_serial != g_anc_id[0].volume_serial) return "path-not-canonical";

    if (k == 0) {
      /* V4 in depth: a fixed NTFS volume. */
      WCHAR root[4] = {prefix[0], L':', L'\\', L'\0'};
      if (GetDriveTypeW(root) != DRIVE_FIXED) return "unsupported-volume";
      WCHAR fs[16];
      memset(fs, 0, sizeof fs);
      if (!GetVolumeInformationByHandleW(h, NULL, 0, NULL, NULL, NULL, fs, 16)) {
        *win32 = GetLastError();
        return "unsupported-volume";
      }
      if (!(fs[0] == L'N' && fs[1] == L'T' && fs[2] == L'F' && fs[3] == L'S' && fs[4] == L'\0')) return "unsupported-volume";
    }
  }
  return NULL;
}

/* ------------------------------------------------------------------------- */
/* The creation descriptor (contract A; test variants: proposal 9.3).        */
/* ------------------------------------------------------------------------- */

static BOOL allow(PACL acl, DWORD flags, DWORD mask, DWORD *sid) { return AddAccessAllowedAceEx(acl, ACL_REVISION, flags, mask, (PSID)sid); }

static BOOL build_descriptor(SECURITY_DESCRIPTOR *sd, int variant) {
  const DWORD oici = OBJECT_INHERIT_ACE | CONTAINER_INHERIT_ACE;
  PACL acl = (PACL)g_acl;
  if (!InitializeSecurityDescriptor(sd, SECURITY_DESCRIPTOR_REVISION)) return FALSE;
  if (!SetSecurityDescriptorOwner(sd, (PSID)g_user_sid, FALSE)) return FALSE;
  if (!InitializeAcl(acl, sizeof g_acl, ACL_REVISION)) return FALSE;
  SECURITY_DESCRIPTOR_CONTROL control = SE_DACL_PROTECTED | SE_DACL_AUTO_INHERITED;
  BOOL dacl_present = TRUE;
  BOOL ok = TRUE;
  switch (variant) {
  case HP_DESC_PRIVATE:
    ok = allow(acl, oici, FILE_ALL_ACCESS, g_user_sid) && allow(acl, oici, FILE_ALL_ACCESS, g_system_sid) && allow(acl, oici, FILE_ALL_ACCESS, g_admins_sid);
    break;
#ifdef BOARDROOM_WORKROOT_TESTING
  case HP_DESC_EXTRA_USERS_READ:
    ok = allow(acl, oici, FILE_ALL_ACCESS, g_user_sid) && allow(acl, oici, FILE_ALL_ACCESS, g_system_sid) && allow(acl, oici, FILE_ALL_ACCESS, g_admins_sid) &&
         allow(acl, oici, 0x1200a9u, g_users_sid);
    break;
  case HP_DESC_NOT_PROTECTED:
    ok = allow(acl, oici, FILE_ALL_ACCESS, g_user_sid) && allow(acl, oici, FILE_ALL_ACCESS, g_system_sid) && allow(acl, oici, FILE_ALL_ACCESS, g_admins_sid);
    control = 0;
    break;
  /* HP_DESC_NULL_DACL: no case (005B.3F.2). The name stays in the fixed list so the command-line
   * shape is unchanged, but hp_fixture_descriptor_ok refuses it in every shape before any
   * file-system operation, and it would reach the default (no descriptor) even if that check
   * were bypassed. A null DACL is never created natively (A-025-03). */
  case HP_DESC_EMPTY_DACL:
    break; /* protected, no entries */
  case HP_DESC_DENY_USER_EA:
    /* Deny write-extended-attributes only (never DELETE or listing); placed first, in canonical order. */
    ok = AddAccessDeniedAceEx(acl, ACL_REVISION, 0, FILE_WRITE_EA, (PSID)g_user_sid) && allow(acl, oici, FILE_ALL_ACCESS, g_user_sid) &&
         allow(acl, oici, FILE_ALL_ACCESS, g_system_sid) && allow(acl, oici, FILE_ALL_ACCESS, g_admins_sid);
    break;
  case HP_DESC_OWNER_RIGHTS:
    ok = allow(acl, oici, FILE_ALL_ACCESS, g_user_sid) && allow(acl, oici, FILE_ALL_ACCESS, g_system_sid) && allow(acl, oici, FILE_ALL_ACCESS, g_admins_sid) &&
         allow(acl, 0, 0x1200a9u, g_owner_rights_sid);
    break;
  case HP_DESC_NO_USER_ENTRY:
    ok = allow(acl, oici, FILE_ALL_ACCESS, g_system_sid) && allow(acl, oici, FILE_ALL_ACCESS, g_admins_sid);
    break;
#endif
  default:
    return FALSE;
  }
  if (!ok) return FALSE;
  if (!SetSecurityDescriptorDacl(sd, TRUE, dacl_present ? acl : NULL, FALSE)) return FALSE;
  if (control != 0 && !SetSecurityDescriptorControl(sd, SE_DACL_PROTECTED | SE_DACL_AUTO_INHERITED, control)) return FALSE;
  return IsValidSecurityDescriptor(sd);
}

/* ------------------------------------------------------------------------- */
/* Verification through the new folder's handle (contract A, proposal 4.3).  */
/* Returns the first failing check, or "ok".                                 */
/* ------------------------------------------------------------------------- */

static const char *verify_descriptor(void) {
  DWORD needed = 0;
  PSECURITY_DESCRIPTOR sd = (PSECURITY_DESCRIPTOR)g_sd_read;
  if (!GetKernelObjectSecurity(g_new, OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION, sd, sizeof g_sd_read, &needed)) return "unreadable";
  if (!IsValidSecurityDescriptor(sd)) return "unreadable";

  /* Read back as SDDL for Node's independent evaluator (sddl.ts). */
  LPWSTR text = NULL;
  ULONG tlen = 0;
  if (ConvertSecurityDescriptorToStringSecurityDescriptorW(sd, SDDL_REVISION_1, OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION, &text, &tlen) && text != NULL) {
    uint16_t units[HP_MAX_SDDL + 1u];
    size_t n = 0;
    while (n <= HP_MAX_SDDL && text[n] != L'\0') {
      units[n] = (uint16_t)text[n];
      n++;
    }
    if (n > HP_MAX_SDDL || !hp_sddl_ascii(units, n, g_sddl, sizeof g_sddl)) g_sddl[0] = '\0';
    LocalFree(text);
  } else {
    g_sddl[0] = '\0';
  }

  PSID owner = NULL;
  BOOL defaulted = FALSE;
  if (!GetSecurityDescriptorOwner(sd, &owner, &defaulted) || owner == NULL || !IsValidSid(owner)) return "unreadable";
  if (!EqualSid(owner, (PSID)g_user_sid)) return "wrong-owner";

  SECURITY_DESCRIPTOR_CONTROL control = 0;
  DWORD revision = 0;
  if (!GetSecurityDescriptorControl(sd, &control, &revision)) return "unreadable";
  BOOL present = FALSE;
  PACL acl = NULL;
  if (!GetSecurityDescriptorDacl(sd, &present, &acl, &defaulted)) return "unreadable";
  if (!present || acl == NULL) return "null-dacl";
  if ((control & SE_DACL_PROTECTED) == 0) return "not-protected";
  if (!IsValidAcl(acl)) return "unreadable";

  ACL_SIZE_INFORMATION asi;
  memset(&asi, 0, sizeof asi);
  if (!GetAclInformation(acl, &asi, sizeof asi, AclSizeInformation)) return "unreadable";
  const DWORD want_flags = OBJECT_INHERIT_ACE | CONTAINER_INHERIT_ACE;
  int seen_user = 0, seen_system = 0, seen_admins = 0;
  const char *bad = NULL;
  for (DWORD i = 0; i < asi.AceCount && i < 64u; i++) {
    LPVOID ace = NULL;
    if (!GetAce(acl, i, &ace) || ace == NULL) return "unreadable";
    ACE_HEADER hdr;
    memcpy(&hdr, ace, sizeof hdr);
    if (hdr.AceType != ACCESS_ALLOWED_ACE_TYPE) {
      if (bad == NULL) bad = "entry-type";
      continue;
    }
    /* ACCESS_ALLOWED_ACE: header (4 bytes), mask (4 bytes), SID from offset 8. */
    if (hdr.AceSize < 8u + 8u) return "unreadable";
    DWORD mask = 0;
    memcpy(&mask, (const BYTE *)ace + 4, sizeof mask);
    PSID sid = (PSID)((BYTE *)ace + 8);
    if (!IsValidSid(sid) || GetLengthSid(sid) > (DWORD)hdr.AceSize - 8u) return "unreadable";
    if ((hdr.AceFlags & INHERITED_ACE) != 0 || (hdr.AceFlags & VALID_INHERIT_FLAGS) != want_flags) {
      if (bad == NULL) bad = "inherit-flags";
    } else if (mask != FILE_ALL_ACCESS) {
      if (bad == NULL) bad = "access-mask";
    }
    if (EqualSid(sid, (PSID)g_user_sid)) seen_user++;
    else if (EqualSid(sid, (PSID)g_system_sid)) seen_system++;
    else if (EqualSid(sid, (PSID)g_admins_sid)) seen_admins++;
    else if (bad == NULL) bad = "extra-entry";
  }
  if (asi.AceCount > 3u || seen_user > 1 || seen_system > 1 || seen_admins > 1) return bad != NULL ? bad : "extra-entry";
  if (bad != NULL) return bad;
  if (seen_user != 1 || seen_system != 1 || seen_admins != 1) return "missing-entry";
  return "ok";
}

/* Emptiness through the handle: only "." and ".." may be listed. Returns "ok", "not-empty" or "unreadable". */
static const char *verify_empty(BOOL can_list) {
  if (!can_list) return "unreadable";
  size_t others = 0;
  FILE_INFO_BY_HANDLE_CLASS cls = FileIdBothDirectoryRestartInfo;
  for (unsigned call = 0; call < DIR_MAX_CALLS; call++) {
    memset(g_dir, 0, sizeof g_dir);
    if (!GetFileInformationByHandleEx(g_new, cls, g_dir, sizeof g_dir)) {
      return GetLastError() == ERROR_NO_MORE_FILES ? (others == 0 ? "ok" : "not-empty") : "unreadable";
    }
    cls = FileIdBothDirectoryInfo;
    const BYTE *base = (const BYTE *)g_dir;
    size_t off = 0;
    for (unsigned entry = 0; entry < 256u; entry++) {
      const size_t name_at = offsetof(FILE_ID_BOTH_DIR_INFO, FileName);
      if (off > sizeof g_dir || sizeof g_dir - off < name_at) return "unreadable";
      DWORD next = 0, name_bytes = 0;
      memcpy(&next, base + off + offsetof(FILE_ID_BOTH_DIR_INFO, NextEntryOffset), sizeof next);
      memcpy(&name_bytes, base + off + offsetof(FILE_ID_BOTH_DIR_INFO, FileNameLength), sizeof name_bytes);
      if (name_bytes > sizeof g_dir - off - name_at || name_bytes % 2u != 0) return "unreadable";
      WCHAR c0 = 0, c1 = 0;
      if (name_bytes >= 2u) memcpy(&c0, base + off + name_at, sizeof c0);
      if (name_bytes >= 4u) memcpy(&c1, base + off + name_at + 2, sizeof c1);
      BOOL dot = (name_bytes == 2u && c0 == L'.') || (name_bytes == 4u && c0 == L'.' && c1 == L'.');
      if (!dot) others++;
      if (next == 0) break;
      if (next % 8u != 0 || next > sizeof g_dir - off) return "unreadable";
      off += next;
    }
  }
  return "unreadable";
}

/* ------------------------------------------------------------------------- */
/* Main sequence.                                                            */
/* ------------------------------------------------------------------------- */

static DWORD run(void) {
  ULONGLONG tick0 = GetTickCount64();
  for (size_t k = 0; k < HP_MAX_COMPONENTS; k++) g_anc[k] = INVALID_HANDLE_VALUE;

  /* Standard output must be a pipe (Node's); without it nothing can be reported. */
  g_out = GetStdHandle(STD_OUTPUT_HANDLE);
  if (g_out == NULL || g_out == INVALID_HANDLE_VALUE || GetFileType(g_out) != FILE_TYPE_PIPE) return HP_EXIT_INTERNAL;

  /* 1. Command line: strict shape, bounded. */
  const WCHAR *raw = GetCommandLineW();
  size_t len = 0;
  while (raw[len] != L'\0') {
    if (len >= HP_MAX_CMDLINE) {
      hp_msg_usage(&g_line);
      (void)write_line(&g_line);
      return HP_EXIT_USAGE;
    }
    g_cmdline[len] = (uint16_t)raw[len];
    len++;
  }
  g_cmdline[len] = 0;
  if (!hp_parse_cmdline(g_cmdline, len, &g_args)) {
    hp_msg_usage(&g_line);
    (void)write_line(&g_line);
    return HP_EXIT_USAGE;
  }
  for (size_t k = 0; k <= g_args.path_len; k++) g_path[k] = (WCHAR)g_args.path[k];

  /* 2. H2: own process ID and creation time, then wait. */
  FILETIME created_ft, exit_ft, kernel_ft, user_ft;
  if (!GetProcessTimes(GetCurrentProcess(), &created_ft, &exit_ft, &kernel_ft, &user_ft)) return HP_EXIT_INTERNAL;
  uint64_t created = ft64(created_ft);
  g_in = GetStdHandle(STD_INPUT_HANDLE);
  if (g_in == NULL || g_in == INVALID_HANDLE_VALUE || GetFileType(g_in) != FILE_TYPE_PIPE) {
    g_in = INVALID_HANDLE_VALUE; /* not ours to close */
    return finish_not_authorized("stdin-not-pipe");
  }
  hp_msg_ready(&g_line, GetCurrentProcessId(), created);
  if (!write_line(&g_line)) return HP_EXIT_INTERNAL;

  /* 3. H5: exactly one complete authorization frame, then end of input, within the self-deadline;
   *    otherwise exit without any file-system operation. */
  GoResult go = read_authorization(created, tick0);
  if (go == GO_DEADLINE) return finish_refused("deadline-exceeded", 0);
  if (go == GO_EOF) return finish_not_authorized("eof");
  if (go == GO_INCOMPLETE) return finish_not_authorized("incomplete");
  if (go == GO_MALFORMED) return finish_not_authorized("malformed");
  if (go != GO_OK) return finish_not_authorized("input-error");

  /* 4. Token. */
  const char *token = check_token();
  if (token != NULL) return finish_refused(token, 0);

  /* 5. Lexical rules again, and no normalization by Windows. */
  if (hp_lexical(g_args.path, g_args.path_len) != HP_LEX_OK) return finish_refused("path-not-canonical", 0);
  {
    WCHAR full[HP_MAX_PATH + 2u];
    DWORD n = GetFullPathNameW(g_path, HP_MAX_PATH + 2u, full, NULL);
    if (n != (DWORD)g_args.path_len) return finish_refused("path-not-canonical", 0);
    for (size_t k = 0; k < g_args.path_len; k++) {
      if (full[k] != g_path[k]) return finish_refused("path-not-canonical", 0);
    }
  }
#ifdef BOARDROOM_WORKROOT_TESTING
  {
    /*
     * Second, native fixture boundary, design R (005B.3F.2): the target must
     * be one of the three shapes of hp_fixture_shape under the current
     * user's Local application data folder, and the descriptor must be
     * allowed for that shape. The helper establishes <local> itself, from
     * the known-folder API (SHGetFolderPathW, CSIDL_LOCAL_APPDATA, the
     * current value), and requires the LOCALAPPDATA value the wrapper passes
     * to name exactly the same folder: a caller can neither choose another
     * root nor make the two sources disagree. Any doubt refuses before the
     * ancestors are opened and before CreateDirectoryW.
     */
    WCHAR known[MAX_PATH + 1];
    WCHAR envl[MAX_PATH + 2];
    memset(known, 0, sizeof known);
    if (SHGetFolderPathW(NULL, CSIDL_LOCAL_APPDATA, NULL, SHGFP_TYPE_CURRENT, known) != S_OK) return finish_refused("fixture-boundary", 0);
    size_t kn = 0;
    while (kn < MAX_PATH && known[kn] != L'\0') kn++;
    if (kn == 0 || kn >= MAX_PATH) return finish_refused("fixture-boundary", 0);
    DWORD en = GetEnvironmentVariableW(L"LOCALAPPDATA", envl, MAX_PATH + 2);
    if (en == 0 || en > MAX_PATH) return finish_refused("fixture-boundary", 0);
    uint16_t k16[MAX_PATH + 1];
    uint16_t e16[MAX_PATH + 2];
    for (size_t k = 0; k < kn; k++) k16[k] = (uint16_t)known[k];
    for (DWORD k = 0; k < en; k++) e16[k] = (uint16_t)envl[k];
    if (!hp_fixture_local_ok(k16, kn) || !hp_fixture_local_agree(k16, kn, e16, en)) return finish_refused("fixture-boundary", 0);
    int shape = hp_fixture_shape(k16, kn, g_args.path, g_args.path_len);
    if (shape == HP_FIXTURE_NONE || !hp_fixture_descriptor_ok(shape, g_args.descriptor)) return finish_refused("fixture-boundary", 0);
  }
#endif

  /* 6. Pin the ancestor chain, then bind it to the authorized chain (A-023-01) while every handle is held. */
  {
    size_t ends[HP_MAX_COMPONENTS];
    if (hp_ancestor_ends(g_args.path, g_args.path_len, ends, HP_MAX_COMPONENTS) != g_auth.count) return finish_refused("ancestor-identity-mismatch", 0);
  }
  DWORD win32 = 0;
  const char *pin = pin_ancestors(&win32);
  if (pin != NULL) return finish_refused(pin, win32);
  if (!hp_chain_equal(&g_auth, g_anc_id, g_anc_count)) return finish_refused("ancestor-identity-mismatch", 0);
#ifdef BOARDROOM_WORKROOT_TESTING
  if (g_args.fault == HP_FAULT_SIGNAL_AFTER_PIN) {
    /* 008D: tell the test that every pin is held, then keep holding them (released only after the creation). */
    hp_msg_pinned(&g_line);
    if (!write_line(&g_line)) return HP_EXIT_INTERNAL;
  }
  if (g_args.fault == HP_FAULT_PAUSE_AFTER_PIN || g_args.fault == HP_FAULT_SIGNAL_AFTER_PIN) Sleep(2000);
#endif

  /* 7. The one write: exclusive creation with the descriptor in the same call. */
  SECURITY_DESCRIPTOR sd;
  if (!build_descriptor(&sd, g_args.descriptor)) return finish_refused("os-error", GetLastError());
  if (!hp_within_deadline(created, now_ft()) || GetTickCount64() - tick0 > HP_DEADLINE_MS) return finish_refused("deadline-exceeded", 0);
  SECURITY_ATTRIBUTES sa;
  sa.nLength = sizeof sa;
  sa.lpSecurityDescriptor = &sd;
  sa.bInheritHandle = FALSE;
  if (!CreateDirectoryW(g_path, &sa)) {
    DWORD e = GetLastError();
    if (e == ERROR_ALREADY_EXISTS) return finish_refused("exists", e);
    if (e == ERROR_PATH_NOT_FOUND || e == ERROR_FILE_NOT_FOUND) return finish_refused("parent-missing", e);
    if (e == ERROR_ACCESS_DENIED) return finish_refused("access-denied", e);
    return finish_refused("os-error", e);
  }
#ifdef BOARDROOM_WORKROOT_TESTING
  if (g_args.fault == HP_FAULT_EXIT_AFTER_CREATE) ExitProcess(HP_EXIT_FAULT);
#endif

  /* 8. Verify through the new folder's own handle. The folder is never removed, whatever the outcome. */
  BOOL can_list = TRUE;
  g_new = open_dir(g_path, FILE_READ_ATTRIBUTES | READ_CONTROL | FILE_LIST_DIRECTORY | SYNCHRONIZE);
  if (g_new == INVALID_HANDLE_VALUE && GetLastError() == ERROR_ACCESS_DENIED) {
    can_list = FALSE; /* reads the descriptor only: this handle does not pin the folder, and verification cannot reach "ok" */
    g_new = open_dir(g_path, FILE_READ_ATTRIBUTES | READ_CONTROL | SYNCHRONIZE);
  }
  if (g_new == INVALID_HANDLE_VALUE) {
    DWORD e = GetLastError();
    cleanup();
    hp_msg_unverifiable(&g_line, e);
    return write_line(&g_line) ? HP_EXIT_RESULT : HP_EXIT_INTERNAL;
  }
  const char *verify = "ok";
  FILE_ATTRIBUTE_TAG_INFO tag;
  BY_HANDLE_FILE_INFORMATION bi;
  FILE_BASIC_INFO basic;
  memset(&tag, 0, sizeof tag);
  memset(&bi, 0, sizeof bi);
  memset(&basic, 0, sizeof basic);
  if (!GetFileInformationByHandle(g_new, &bi) || !GetFileInformationByHandleEx(g_new, FileBasicInfo, &basic, sizeof basic) || basic.CreationTime.QuadPart < 0) {
    DWORD e = GetLastError();
    cleanup();
    hp_msg_unverifiable(&g_line, e);
    return write_line(&g_line) ? HP_EXIT_RESULT : HP_EXIT_INTERNAL;
  }
  uint64_t file_id = ((uint64_t)bi.nFileIndexHigh << 32) | (uint64_t)bi.nFileIndexLow;
  uint64_t birth = (uint64_t)basic.CreationTime.QuadPart;
  if (!GetFileInformationByHandleEx(g_new, FileAttributeTagInfo, &tag, sizeof tag)) verify = "unreadable";
  else if ((tag.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) != 0 || (tag.FileAttributes & FILE_ATTRIBUTE_DIRECTORY) == 0) verify = "not-directory";
  else if (!final_path_is(g_new, g_path, g_args.path_len)) verify = "identity-mismatch";
  else if (g_anc_count == 0 || bi.dwVolumeSerialNumber != g_anc_id[g_anc_count - 1u].volume_serial) verify = "identity-mismatch";
  if (is_ok(verify)) {
    for (size_t k = 0; k < g_anc_count; k++) {
      if (g_anc_id[k].file_id == file_id) verify = "identity-mismatch";
    }
  }
  if (is_ok(verify) && (birth < created || birth > now_ft())) verify = "creation-time";
  const char *desc = verify_descriptor(); /* always run: it also reads the SDDL */
  if (is_ok(verify)) verify = desc;
  if (is_ok(verify)) verify = verify_empty(can_list);

  HpAncestor anc[HP_MAX_COMPONENTS];
  size_t n_anc = g_anc_count;
  for (size_t k = 0; k < n_anc; k++) anc[k] = g_anc_id[k];
  uint32_t serial = bi.dwVolumeSerialNumber;
  uint32_t links = bi.nNumberOfLinks;

  /* 9. Release every handle, then report. */
  cleanup();
#ifdef BOARDROOM_WORKROOT_TESTING
  if (g_args.fault == HP_FAULT_BAD_OUTPUT) {
    hp_line_init(&g_line);
    hp_put(&g_line, "{\"protocol\":1,\"phase\":\"result\",\"outcome\":");
    hp_end(&g_line);
    return write_line(&g_line) ? HP_EXIT_RESULT : HP_EXIT_INTERNAL;
  }
#endif
  hp_msg_created(&g_line, serial, file_id, birth, anc, n_anc, links, verify, g_sddl);
  return write_line(&g_line) ? HP_EXIT_RESULT : HP_EXIT_INTERNAL;
}

void helper_entry(void);
void helper_entry(void) { ExitProcess(run()); }
