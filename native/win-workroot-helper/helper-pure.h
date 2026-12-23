/*
 * helper-pure.h: the pure (operating-system independent) part of
 * boardroom-workroot.exe, the native work-root creation helper
 * (Assignment 005B.3C, step S3.2; E-12 option A).
 *
 * Nothing in this header calls Windows. helper.c includes it for the real
 * work, and test S3-L36 compiles the very same code with the cloud's host
 * compiler (at -O0, -O2 and with sanitizers) through
 * test/native/workroot-helper-pure-driver.c, so the command-line tokenizer,
 * the lexical path rules, the authorization ("go") reader, the fixture
 * boundary rule of the test variant and every output line are exercised
 * without Windows.
 *
 * Rules carried over from the launcher (004A.3, RC-1):
 *   - every buffer has a fixed capacity and every write is bounds-checked;
 *   - no array is read beyond its declared length;
 *   - no heap allocation; no C runtime (the helper is freestanding).
 *
 * UTF-16 text is handled as uint16_t code units. helper.c copies the
 * command line unit by unit into a uint16_t buffer (no pointer casts
 * between wchar_t and uint16_t).
 */
#ifndef BOARDROOM_WORKROOT_HELPER_PURE_H
#define BOARDROOM_WORKROOT_HELPER_PURE_H

#include <stddef.h>
#include <stdint.h>

/* ------------------------------------------------------------------------- */
/* Fixed limits (protocol 2; native/win-workroot-helper/PROTOCOL.md).        */
/* ------------------------------------------------------------------------- */

#define HP_PROTOCOL 2
#define HP_HELPER_VERSION "2.0.0"
/* Whole command line, UTF-16 units, without the terminator. */
#define HP_MAX_CMDLINE 1024u
/* V3: the work root is at most 100 UTF-16 units (ADR-007). */
#define HP_MAX_PATH 100u
/* Path components including the drive root ("X:\" + at most 49 more). */
#define HP_MAX_COMPONENTS 50u
/* One output line, without its line feed. */
#define HP_MAX_LINE 4096u
/* The SDDL read back from the new folder, ASCII. */
#define HP_MAX_SDDL 512u
/*
 * The authorization frame (005B.3C.1, A-023-01 and A-023-03):
 * "go <n>" then n times " <volumeSerial>:<fileId>", one line feed, then end
 * of input. Longest frame: 5 + 50 * 26 + 1 = 1306 bytes.
 */
#define HP_AUTH_MAX 1400u

/* Exit codes (PROTOCOL.md section 7). */
#define HP_EXIT_RESULT 0u          /* a well-formed result line was written */
#define HP_EXIT_USAGE 2u           /* command line not in the accepted shape */
#define HP_EXIT_NOT_AUTHORIZED 3u  /* no complete authorization frame followed by end of input */
#define HP_EXIT_INTERNAL 4u        /* standard output unusable or process times unavailable */
#define HP_EXIT_FAULT 70u          /* test variant only: exit-after-create */

/* Provided by the C runtime on the host, and by helper.c on Windows. */
void *memcpy(void *dst, const void *src, size_t n);

/* One file identity as the helper reports and compares it. */
typedef struct {
  uint32_t volume_serial;
  uint64_t file_id;
} HpAncestor;

/* ------------------------------------------------------------------------- */
/* Test-variant enumerations (fixed; no free-form input).                    */
/* ------------------------------------------------------------------------- */

enum {
  HP_DESC_PRIVATE = 0, /* the only descriptor of the production helper */
#ifdef BOARDROOM_WORKROOT_TESTING
  HP_DESC_EXTRA_USERS_READ,
  HP_DESC_NOT_PROTECTED,
  HP_DESC_NULL_DACL,
  HP_DESC_EMPTY_DACL,
  HP_DESC_DENY_USER_EA,
  HP_DESC_OWNER_RIGHTS,
  HP_DESC_NO_USER_ENTRY,
#endif
  HP_DESC_COUNT
};

enum {
  HP_FAULT_NONE = 0,
#ifdef BOARDROOM_WORKROOT_TESTING
  HP_FAULT_EXIT_AFTER_CREATE,
  HP_FAULT_PAUSE_AFTER_PIN,
  HP_FAULT_BAD_OUTPUT,
  HP_FAULT_SIGNAL_AFTER_PIN,
#endif
  HP_FAULT_COUNT
};

#ifdef BOARDROOM_WORKROOT_TESTING
static const char *const HP_DESC_NAMES[HP_DESC_COUNT] = {
    "private", "extra-users-read", "not-protected", "null-dacl", "empty-dacl", "deny-user-ea", "owner-rights", "no-user-entry",
};
static const char *const HP_FAULT_NAMES[HP_FAULT_COUNT] = {"none", "exit-after-create", "pause-after-pin", "bad-output", "signal-after-pin"};
#define HP_VARIANT_NAME "test"
#else
#define HP_VARIANT_NAME "production"
#endif

/* ------------------------------------------------------------------------- */
/* Small bounded helpers.                                                    */
/* ------------------------------------------------------------------------- */

static int hp_ascii_eq_u16(const uint16_t *a, size_t alen, const char *b) {
  size_t i = 0;
  for (; i < alen; i++) {
    if (b[i] == '\0' || a[i] != (uint16_t)(unsigned char)b[i]) return 0;
  }
  return b[i] == '\0';
}

static uint16_t hp_ascii_upper(uint16_t c) { return (c >= 'a' && c <= 'z') ? (uint16_t)(c - 32u) : c; }

/* ------------------------------------------------------------------------- */
/* Command line (PROTOCOL.md section 2).                                     */
/*                                                                           */
/* Accepted shape, nothing else:                                             */
/*   <program> SP "create" SP DQUOTE <path> DQUOTE                (production)*/
/*   ... DQUOTE <path> DQUOTE SP <descriptor> SP <fault>        (test variant)*/
/* <program> is a quoted span without quotes, or a run without spaces/tabs;  */
/* its content is ignored. Separators are exactly one space. The path is     */
/* 1 to 100 units, none of them a quote or a control character (< 0x20).     */
/* ------------------------------------------------------------------------- */

typedef struct {
  uint16_t path[HP_MAX_PATH + 1u];
  size_t path_len;
  int descriptor;
  int fault;
} HpArgs;

/* Reads an ASCII token [a-z-] up to a space or the end; returns its length, 0 if empty or not that shape. */
static size_t hp_token(const uint16_t *cl, size_t len, size_t at) {
  size_t i = at;
  while (i < len && cl[i] != ' ') {
    uint16_t c = cl[i];
    if (!((c >= 'a' && c <= 'z') || c == '-')) return 0;
    if (i - at >= 32u) return 0;
    i++;
  }
  return i - at;
}

#ifdef BOARDROOM_WORKROOT_TESTING
static int hp_lookup(const uint16_t *tok, size_t n, const char *const *names, int count) {
  for (int k = 0; k < count; k++) {
    if (hp_ascii_eq_u16(tok, n, names[k])) return k;
  }
  return -1;
}
#endif

/* Returns 1 and fills *a when the command line has the accepted shape; 0 otherwise. */
static int hp_parse_cmdline(const uint16_t *cl, size_t len, HpArgs *a) {
  a->path_len = 0;
  a->path[0] = 0;
  a->descriptor = HP_DESC_PRIVATE;
  a->fault = HP_FAULT_NONE;
  if (len == 0 || len > HP_MAX_CMDLINE) return 0;
  size_t i = 0;
  /* Program token. */
  if (cl[0] == '"') {
    i = 1;
    while (i < len && cl[i] != '"') i++;
    if (i >= len) return 0;
    i++; /* closing quote */
  } else {
    while (i < len && cl[i] != ' ' && cl[i] != '\t') i++;
  }
  if (i == 0) return 0;
  /* SP "create" SP */
  if (i >= len || cl[i] != ' ') return 0;
  i++;
  size_t t = hp_token(cl, len, i);
  if (t == 0 || !hp_ascii_eq_u16(cl + i, t, "create")) return 0;
  i += t;
  if (i >= len || cl[i] != ' ') return 0;
  i++;
  /* DQUOTE path DQUOTE */
  if (i >= len || cl[i] != '"') return 0;
  i++;
  size_t start = i;
  while (i < len && cl[i] != '"') {
    if (cl[i] < 0x20u) return 0;
    if (i - start >= HP_MAX_PATH) return 0;
    i++;
  }
  if (i >= len) return 0; /* no closing quote */
  size_t plen = i - start;
  if (plen == 0) return 0;
  for (size_t k = 0; k < plen; k++) a->path[k] = cl[start + k];
  a->path[plen] = 0;
  a->path_len = plen;
  i++; /* closing quote */
#ifdef BOARDROOM_WORKROOT_TESTING
  /* SP descriptor SP fault, both from fixed lists. */
  if (i >= len || cl[i] != ' ') return 0;
  i++;
  t = hp_token(cl, len, i);
  int d = t == 0 ? -1 : hp_lookup(cl + i, t, HP_DESC_NAMES, HP_DESC_COUNT);
  if (d < 0) return 0;
  i += t;
  if (i >= len || cl[i] != ' ') return 0;
  i++;
  t = hp_token(cl, len, i);
  int f = t == 0 ? -1 : hp_lookup(cl + i, t, HP_FAULT_NAMES, HP_FAULT_COUNT);
  if (f < 0) return 0;
  i += t;
  a->descriptor = d;
  a->fault = f;
#endif
  return i == len;
}

/* ------------------------------------------------------------------------- */
/* Lexical rules V1 to V3 (mirror of lexicalCheck in                         */
/* src/readiness/work-root.ts, win32 branch). Defence in depth: Node ran      */
/* them first. No file-system access.                                        */
/* ------------------------------------------------------------------------- */

/* JavaScript String.prototype.trimEnd white space (ECMAScript WhiteSpace and LineTerminator). */
static int hp_js_space(uint16_t c) {
  return c == 0x09 || c == 0x0A || c == 0x0B || c == 0x0C || c == 0x0D || c == 0x20 || c == 0xA0 || c == 0x1680 ||
         (c >= 0x2000 && c <= 0x200A) || c == 0x2028 || c == 0x2029 || c == 0x202F || c == 0x205F || c == 0x3000 || c == 0xFEFF;
}

/* Reserved device names: CON PRN AUX NUL COM0-9 COM¹²³ LPT0-9 LPT¹²³ CONIN$ CONOUT$ (case-insensitive ASCII). */
static int hp_reserved(const uint16_t *s, size_t n) {
  static const char *const three[] = {"CON", "PRN", "AUX", "NUL"};
  uint16_t u[7];
  if (n == 0 || n > 7) return 0;
  for (size_t k = 0; k < n; k++) u[k] = hp_ascii_upper(s[k]);
  if (n == 3) {
    for (int k = 0; k < 4; k++) {
      if (hp_ascii_eq_u16(u, 3, three[k])) return 1;
    }
  }
  if (n == 4 && (hp_ascii_eq_u16(u, 3, "COM") || hp_ascii_eq_u16(u, 3, "LPT"))) {
    uint16_t d = u[3];
    if ((d >= '0' && d <= '9') || d == 0xB9 || d == 0xB2 || d == 0xB3) return 1;
  }
  if (n == 6 && hp_ascii_eq_u16(u, 6, "CONIN$")) return 1;
  if (n == 7 && hp_ascii_eq_u16(u, 7, "CONOUT$")) return 1;
  return 0;
}

enum {
  HP_LEX_OK = 0,
  HP_LEX_V1 = 1, /* not an X:\ drive-letter path, UNC/device form, forward slash */
  HP_LEX_V2 = 2, /* drive root, empty/dot segment, trailing dot or space, colon, forbidden character, device name */
  HP_LEX_V3 = 3  /* longer than 100 units */
};

static int hp_lexical(const uint16_t *p, size_t n) {
  if (n == 0) return HP_LEX_V1;
  if (n >= 2 && (p[0] == '\\' || p[0] == '/') && (p[1] == '\\' || p[1] == '/')) return HP_LEX_V1;
  if (n < 3) return HP_LEX_V1;
  uint16_t d = p[0];
  if (!((d >= 'A' && d <= 'Z') || (d >= 'a' && d <= 'z')) || p[1] != ':' || p[2] != '\\') return HP_LEX_V1;
  for (size_t k = 0; k < n; k++) {
    if (p[k] == '/') return HP_LEX_V1;
  }
  if (n == 3) return HP_LEX_V2;
  size_t s = 3;
  while (s <= n) {
    size_t e = s;
    while (e < n && p[e] != '\\') e++;
    size_t len = e - s;
    const uint16_t *seg = p + s;
    if (len == 0) return HP_LEX_V2;
    if (len == 1 && seg[0] == '.') return HP_LEX_V2;
    if (len == 2 && seg[0] == '.' && seg[1] == '.') return HP_LEX_V2;
    if (seg[len - 1] == '.' || seg[len - 1] == ' ') return HP_LEX_V2;
    for (size_t k = 0; k < len; k++) {
      uint16_t c = seg[k];
      if (c == ':' || c == '*' || c == '?' || c == '"' || c == '<' || c == '>' || c == '|' || c < 0x20) return HP_LEX_V2;
    }
    /* Base name: up to the first dot, white space trimmed at the end. */
    size_t b = 0;
    while (b < len && seg[b] != '.') b++;
    while (b > 0 && hp_js_space(seg[b - 1])) b--;
    if (hp_reserved(seg, b)) return HP_LEX_V2;
    s = e + 1;
  }
  if (n > HP_MAX_PATH) return HP_LEX_V3;
  return HP_LEX_OK;
}

/*
 * Component ends: ends[k] is the length of the k-th prefix to open, from the
 * drive root ("X:\", length 3) down to the parent of the target. The target
 * itself (length n) is not included. Call only after hp_lexical returned OK.
 * Returns the number of prefixes, 0 on overflow.
 */
static size_t hp_ancestor_ends(const uint16_t *p, size_t n, size_t *ends, size_t cap) {
  size_t count = 0;
  if (cap == 0) return 0;
  ends[count++] = 3; /* X:\ */
  for (size_t k = 3; k < n; k++) {
    if (p[k] == '\\') {
      if (count >= cap) return 0;
      ends[count++] = k; /* prefix without the trailing backslash */
    }
  }
  return count;
}

/* ------------------------------------------------------------------------- */
/* Authorization frame (PROTOCOL.md section 4; protocol 2).                  */
/* ------------------------------------------------------------------------- */

/* The ancestor chain the writer authorized (C0), drive root first. */
typedef struct {
  size_t count;
  HpAncestor anc[HP_MAX_COMPONENTS];
} HpAuth;

enum { HP_AUTH_OK = 0, HP_AUTH_EMPTY = 1, HP_AUTH_INCOMPLETE = 2, HP_AUTH_MALFORMED = 3 };

/*
 * Canonical lowercase hexadecimal, no leading zeros ("0" for zero), at most
 * max_digits digits, starting at *i and ending before a non-hex byte.
 */
static int hp_auth_hex(const unsigned char *b, size_t end, size_t *i, unsigned max_digits, uint64_t *out) {
  size_t k = *i;
  uint64_t v = 0;
  unsigned digits = 0;
  while (k < end) {
    unsigned char c = b[k];
    unsigned d;
    if (c >= '0' && c <= '9') d = (unsigned)(c - '0');
    else if (c >= 'a' && c <= 'f') d = (unsigned)(c - 'a') + 10u;
    else break;
    if (digits == 1u && v == 0u) return 0; /* leading zero */
    if (++digits > max_digits) return 0;
    v = (v << 4) | d;
    k++;
  }
  if (digits == 0u) return 0;
  *i = k;
  *out = v;
  return 1;
}

/*
 * Classifies everything read from standard input up to end of input.
 * Exactly one complete frame is OK. Nothing is EMPTY. Bytes without a line
 * feed are INCOMPLETE. Anything else (a second frame, trailing bytes, a bad
 * token, a count that does not match the entries, more than 50 entries,
 * oversize input) is MALFORMED.
 */
static int hp_parse_auth(const unsigned char *b, size_t n, HpAuth *a) {
  a->count = 0;
  if (n == 0u) return HP_AUTH_EMPTY;
  if (n > HP_AUTH_MAX) return HP_AUTH_MALFORMED;
  size_t lf = 0, lfs = 0;
  for (size_t k = 0; k < n; k++) {
    if (b[k] == '\n') {
      lf = k;
      lfs++;
    }
  }
  if (lfs == 0u) return HP_AUTH_INCOMPLETE;
  if (lfs != 1u || lf != n - 1u) return HP_AUTH_MALFORMED;
  size_t end = n - 1u;
  if (end < 4u || b[0] != 'g' || b[1] != 'o' || b[2] != ' ') return HP_AUTH_MALFORMED;
  size_t i = 3;
  /* count: decimal 1..50, no leading zero */
  uint64_t count = 0;
  unsigned digits = 0;
  while (i < end && b[i] >= '0' && b[i] <= '9') {
    if (digits == 1u && count == 0u) return HP_AUTH_MALFORMED;
    if (++digits > 2u) return HP_AUTH_MALFORMED;
    count = count * 10u + (uint64_t)(b[i] - '0');
    i++;
  }
  if (digits == 0u || count == 0u || count > HP_MAX_COMPONENTS) return HP_AUTH_MALFORMED;
  for (size_t k = 0; k < (size_t)count; k++) {
    if (i >= end || b[i] != ' ') return HP_AUTH_MALFORMED;
    i++;
    uint64_t vs = 0, fid = 0;
    if (!hp_auth_hex(b, end, &i, 8u, &vs)) return HP_AUTH_MALFORMED;
    if (i >= end || b[i] != ':') return HP_AUTH_MALFORMED;
    i++;
    if (!hp_auth_hex(b, end, &i, 16u, &fid)) return HP_AUTH_MALFORMED;
    a->anc[k].volume_serial = (uint32_t)vs;
    a->anc[k].file_id = fid;
  }
  if (i != end) return HP_AUTH_MALFORMED;
  a->count = (size_t)count;
  return HP_AUTH_OK;
}

/* 1 when the observed (pinned) chain is exactly the authorized one: same length, same order, same identities. */
static int hp_chain_equal(const HpAuth *a, const HpAncestor *obs, size_t n) {
  if (a->count != n || n == 0u || n > HP_MAX_COMPONENTS) return 0;
  for (size_t k = 0; k < n; k++) {
    if (a->anc[k].volume_serial != obs[k].volume_serial || a->anc[k].file_id != obs[k].file_id) return 0;
  }
  return 1;
}

/* ------------------------------------------------------------------------- */
/* Test variant: native fixture boundary, design R (005B.3F.2; plan           */
/* 005B.3F.1A section 1.4). Replaces the 005B.3E %TEMP% rule.                */
/*                                                                           */
/* <local> is the current user's Local application data folder as the       */
/* helper itself establishes it (helper.c: the known-folder API, which must  */
/* equal the LOCALAPPDATA value the wrapper passes). Exactly three target    */
/* shapes are accepted, and nothing else:                                    */
/*   1. <local>\br-s3-<R>              the run container                     */
/*   2. <local>\br-s3-<R>\b-<R>        a case base                           */
/*   3. <local>\br-s3-<R>\b-<R>\<name> a case leaf (helper rows)             */
/* <R> is exactly 24 of [A-Za-z0-9_-] (144 random bits); <name> is 1..32 of  */
/* [A-Za-z0-9_-]. ASCII letters compare case-insensitively inside <local>;   */
/* the fixture components compare exactly. Shapes 1 and 2 accept only the    */
/* private (contract A) descriptor; shape 3 accepts the fixed test           */
/* descriptors; the null DACL is refused in every shape (A-025-03).          */
/* ------------------------------------------------------------------------- */

#ifdef BOARDROOM_WORKROOT_TESTING
#define HP_FIXTURE_NONE 0
#define HP_FIXTURE_CONTAINER 1
#define HP_FIXTURE_BASE 2
#define HP_FIXTURE_LEAF 3
/* Length of every random fixture component (container and case base). */
#define HP_FIXTURE_RANDOM 24u
/* Longest <local> accepted (the known-folder buffer is MAX_PATH units). */
#define HP_FIXTURE_LOCAL_MAX 259u

static int hp_fixture_char(uint16_t c) {
  return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-';
}

/*
 * <local> itself: "X:\" followed by at least one more unit, no trailing
 * backslash, no forward slash, quote or control character, and no empty,
 * "." or ".." component. 1 when acceptable.
 */
static int hp_fixture_local_ok(const uint16_t *local, size_t llen) {
  if (llen < 4u || llen > HP_FIXTURE_LOCAL_MAX) return 0;
  uint16_t d = hp_ascii_upper(local[0]);
  if (d < 'A' || d > 'Z' || local[1] != ':' || local[2] != '\\' || local[llen - 1u] == '\\') return 0;
  size_t seg = 3u;
  for (size_t i = 3u; i <= llen; i++) {
    if (i == llen || local[i] == '\\') {
      size_t sl = i - seg;
      if (sl == 0u) return 0;
      if (sl == 1u && local[seg] == '.') return 0;
      if (sl == 2u && local[seg] == '.' && local[seg + 1u] == '.') return 0;
      seg = i + 1u;
      continue;
    }
    if (local[i] < 0x20u || local[i] == '/' || local[i] == '"' || local[i] == ':') return 0;
  }
  return 1;
}

/* 1 when both texts name the same <local>: equal length, ASCII letters folded, everything else exact. */
static int hp_fixture_local_agree(const uint16_t *a, size_t alen, const uint16_t *b, size_t blen) {
  if (alen != blen || alen == 0u) return 0;
  for (size_t k = 0; k < alen; k++) {
    if (hp_ascii_upper(a[k]) != hp_ascii_upper(b[k])) return 0;
  }
  return 1;
}

/* Matches "<prefix><24 fixture chars>" at p[i..]; returns the index after it, or 0. */
static size_t hp_fixture_random(const uint16_t *p, size_t n, size_t i, const char *prefix) {
  for (size_t k = 0; prefix[k] != '\0'; k++) {
    if (i >= n || p[i] != (uint16_t)(unsigned char)prefix[k]) return 0;
    i++;
  }
  for (size_t k = 0; k < HP_FIXTURE_RANDOM; k++) {
    if (i >= n || !hp_fixture_char(p[i])) return 0;
    i++;
  }
  return i;
}

/* The shape of a target (HP_FIXTURE_NONE when it is none of the three). */
static int hp_fixture_shape(const uint16_t *local, size_t llen, const uint16_t *p, size_t n) {
  if (!hp_fixture_local_ok(local, llen) || n <= llen + 1u) return HP_FIXTURE_NONE;
  for (size_t k = 0; k < llen; k++) {
    if (hp_ascii_upper(local[k]) != hp_ascii_upper(p[k])) return HP_FIXTURE_NONE;
  }
  if (p[llen] != '\\') return HP_FIXTURE_NONE;
  size_t i = hp_fixture_random(p, n, llen + 1u, "br-s3-");
  if (i == 0u) return HP_FIXTURE_NONE;
  if (i == n) return HP_FIXTURE_CONTAINER;
  if (p[i] != '\\') return HP_FIXTURE_NONE;
  i = hp_fixture_random(p, n, i + 1u, "b-");
  if (i == 0u) return HP_FIXTURE_NONE;
  if (i == n) return HP_FIXTURE_BASE;
  if (p[i] != '\\') return HP_FIXTURE_NONE;
  i++;
  size_t c = i;
  while (i < n) {
    if (!hp_fixture_char(p[i])) return HP_FIXTURE_NONE;
    i++;
  }
  return (i - c >= 1u && i - c <= 32u) ? HP_FIXTURE_LEAF : HP_FIXTURE_NONE;
}

/* 1 when the descriptor may be created at a target of this shape. */
static int hp_fixture_descriptor_ok(int shape, int descriptor) {
  if (descriptor < 0 || descriptor >= HP_DESC_COUNT) return 0;
  if (descriptor == HP_DESC_NULL_DACL) return 0; /* never natively (A-025-03), in any shape */
  if (shape == HP_FIXTURE_CONTAINER || shape == HP_FIXTURE_BASE) return descriptor == HP_DESC_PRIVATE;
  return shape == HP_FIXTURE_LEAF;
}
#endif

/* ------------------------------------------------------------------------- */
/* Output: one line of ASCII JSON (PROTOCOL.md section 5).                   */
/* ------------------------------------------------------------------------- */

typedef struct {
  char data[HP_MAX_LINE + 2u]; /* line, line feed, terminator */
  size_t len;
  int overflow;
} HpLine;

static void hp_line_init(HpLine *l) {
  l->len = 0;
  l->overflow = 0;
  l->data[0] = '\0';
}

/* Appends ASCII text. Only printable ASCII without quote or backslash is written; anything else marks overflow (invalid). */
static void hp_put(HpLine *l, const char *s) {
  while (*s != '\0') {
    unsigned char c = (unsigned char)*s;
    if (l->len >= HP_MAX_LINE || c < 0x20u || c > 0x7Eu) {
      l->overflow = 1;
      return;
    }
    l->data[l->len++] = (char)c;
    s++;
  }
  l->data[l->len] = '\0';
}

/* A JSON string value from a fixed, safe ASCII set (no quote, no backslash). */
static void hp_put_strval(HpLine *l, const char *s) {
  for (const char *q = s; *q != '\0'; q++) {
    if (*q == '"' || *q == '\\') {
      l->overflow = 1;
      return;
    }
  }
  hp_put(l, "\"");
  hp_put(l, s);
  hp_put(l, "\"");
}

static void hp_put_u64(HpLine *l, uint64_t v) {
  char tmp[24];
  size_t i = 0;
  do {
    tmp[i++] = (char)('0' + (int)(v % 10u));
    v /= 10u;
  } while (v != 0u && i < 21u);
  char out[24];
  size_t j = 0;
  while (i > 0) out[j++] = tmp[--i];
  out[j] = '\0';
  hp_put(l, out);
}

/* Lowercase hexadecimal, no prefix, no leading zeros ("0" for zero): the identity form of the journal schema. */
static void hp_put_hex(HpLine *l, uint64_t v) {
  static const char digits[] = "0123456789abcdef";
  char tmp[20];
  size_t i = 0;
  do {
    tmp[i++] = digits[v & 0xFu];
    v >>= 4;
  } while (v != 0u && i < 16u);
  char out[20];
  size_t j = 0;
  while (i > 0) out[j++] = tmp[--i];
  out[j] = '\0';
  hp_put(l, out);
}

static void hp_end(HpLine *l) {
  if (l->overflow) return;
  /* data has room for the line feed and the terminator beyond HP_MAX_LINE */
  l->data[l->len++] = '\n';
  l->data[l->len] = '\0';
}

static void hp_open(HpLine *l, const char *phase) {
  hp_line_init(l);
  hp_put(l, "{\"protocol\":");
  hp_put_u64(l, HP_PROTOCOL);
  hp_put(l, ",\"phase\":");
  hp_put_strval(l, phase);
}

/* {"protocol":2,"phase":"usage"} */
static void hp_msg_usage(HpLine *l) {
  hp_open(l, "usage");
  hp_put(l, "}");
  hp_end(l);
}

/* {"protocol":2,"phase":"ready","helper":"2.0.0","variant":"production","pid":N,"creationTime":"N"} */
static void hp_msg_ready(HpLine *l, uint32_t pid, uint64_t creation_time) {
  hp_open(l, "ready");
  hp_put(l, ",\"helper\":");
  hp_put_strval(l, HP_HELPER_VERSION);
  hp_put(l, ",\"variant\":");
  hp_put_strval(l, HP_VARIANT_NAME);
  hp_put(l, ",\"pid\":");
  hp_put_u64(l, pid);
  hp_put(l, ",\"creationTime\":\"");
  hp_put_u64(l, creation_time);
  hp_put(l, "\"}");
  hp_end(l);
}

#ifdef BOARDROOM_WORKROOT_TESTING
/* {"protocol":2,"phase":"pinned"} (signal-after-pin only, 008D): the whole chain is pinned and equals the authorized chain. */
static void hp_msg_pinned(HpLine *l) {
  hp_open(l, "pinned");
  hp_put(l, "}");
  hp_end(l);
}
#endif

/* {"protocol":2,"phase":"not-authorized","reason":"eof|incomplete|malformed|input-error|stdin-not-pipe"} */
static void hp_msg_not_authorized(HpLine *l, const char *reason) {
  hp_open(l, "not-authorized");
  hp_put(l, ",\"reason\":");
  hp_put_strval(l, reason);
  hp_put(l, "}");
  hp_end(l);
}

/* {"protocol":2,"phase":"result","outcome":"refused","reason":"...","win32":N} */
static void hp_msg_refused(HpLine *l, const char *reason, uint32_t win32) {
  hp_open(l, "result");
  hp_put(l, ",\"outcome\":\"refused\",\"reason\":");
  hp_put_strval(l, reason);
  hp_put(l, ",\"win32\":");
  hp_put_u64(l, win32);
  hp_put(l, "}");
  hp_end(l);
}

/* {"protocol":2,"phase":"result","outcome":"created-unverifiable","win32":N}: created, but no handle could be opened. */
static void hp_msg_unverifiable(HpLine *l, uint32_t win32) {
  hp_open(l, "result");
  hp_put(l, ",\"outcome\":\"created-unverifiable\",\"win32\":");
  hp_put_u64(l, win32);
  hp_put(l, "}");
  hp_end(l);
}


/*
 * {"protocol":2,"phase":"result","outcome":"created",
 *  "identity":{"volumeSerial":"h","fileId":"h","creationTime":"d"},
 *  "ancestorIdentities":[{"volumeSerial":"h","fileId":"h"},...],
 *  "linkCount":N,"verify":"ok","sddl":"O:...D:..."}
 * sddl is the empty string when it could not be read (verify is then not "ok").
 */
static void hp_msg_created(HpLine *l, uint32_t volume_serial, uint64_t file_id, uint64_t creation_time, const HpAncestor *anc, size_t n_anc, uint32_t link_count, const char *verify, const char *sddl) {
  hp_open(l, "result");
  hp_put(l, ",\"outcome\":\"created\",\"identity\":{\"volumeSerial\":\"");
  hp_put_hex(l, volume_serial);
  hp_put(l, "\",\"fileId\":\"");
  hp_put_hex(l, file_id);
  hp_put(l, "\",\"creationTime\":\"");
  hp_put_u64(l, creation_time);
  hp_put(l, "\"},\"ancestorIdentities\":[");
  for (size_t k = 0; k < n_anc && k < HP_MAX_COMPONENTS; k++) {
    hp_put(l, k == 0 ? "{\"volumeSerial\":\"" : ",{\"volumeSerial\":\"");
    hp_put_hex(l, anc[k].volume_serial);
    hp_put(l, "\",\"fileId\":\"");
    hp_put_hex(l, anc[k].file_id);
    hp_put(l, "\"}");
  }
  if (n_anc > HP_MAX_COMPONENTS) l->overflow = 1;
  hp_put(l, "],\"linkCount\":");
  hp_put_u64(l, link_count);
  hp_put(l, ",\"verify\":");
  hp_put_strval(l, verify);
  hp_put(l, ",\"sddl\":");
  hp_put_strval(l, sddl);
  hp_put(l, "}");
  hp_end(l);
}

/*
 * SDDL characters the helper passes on: the alphabet of
 * ConvertSecurityDescriptorToStringSecurityDescriptorW output for an owner
 * and a DACL (letters, digits, ':', ';', '(', ')', '-'). Converts UTF-16 to
 * ASCII into out (capacity cap, including the terminator). Returns 1 when
 * every unit is in that set and it fits; 0 otherwise (out is then "").
 */
static int hp_sddl_ascii(const uint16_t *s, size_t n, char *out, size_t cap) {
  if (cap == 0) return 0;
  out[0] = '\0';
  if (n == 0 || n >= cap || n > HP_MAX_SDDL) return 0;
  for (size_t k = 0; k < n; k++) {
    uint16_t c = s[k];
    int ok = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == ':' || c == ';' || c == '(' || c == ')' || c == '-';
    if (!ok) {
      out[0] = '\0';
      return 0;
    }
    out[k] = (char)c;
  }
  out[n] = '\0';
  return 1;
}

/* ------------------------------------------------------------------------- */
/* FILETIME arithmetic (100-nanosecond units).                                */
/* ------------------------------------------------------------------------- */

/* The self-deadline (proposal 15.4, 23.1): 5 seconds after the helper's own creation time. */
#define HP_DEADLINE_UNITS 50000000ull
#define HP_DEADLINE_MS 5000ull

/* 1 while now lies in [created, created + 5 s]; 0 otherwise (clock behind the creation time counts as expired). */
static int hp_within_deadline(uint64_t created, uint64_t now) {
  if (now < created) return 0;
  return now - created <= HP_DEADLINE_UNITS;
}

#endif
