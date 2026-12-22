/*
 * S3-L36 driver (Assignment 005B.3C, step S3.2): runs the native work-root
 * helper's pure code (native/win-workroot-helper/helper-pure.h) on the host.
 *
 * test/s3/s14-helper-pure-c.test.ts compiles this file at -O0 and -O2, with
 * and without -DBOARDROOM_WORKROOT_TESTING (the production and test-variant
 * builds of the same header), plus an AddressSanitizer and
 * UndefinedBehaviorSanitizer build, then feeds it one command per input line
 * and checks every answer against an independent TypeScript model and
 * Boardroom's protocol parser. No Windows API is involved; nothing is
 * created or started.
 *
 * Commands (fields separated by one space; UTF-16 text as hexadecimal of the
 * 16-bit units, 4 digits each; "-" for empty):
 *   cmd <u16hex>              -> "ok <pathhex> <descriptor> <fault>" | "usage"
 *   lex <u16hex>              -> "<code>" (0 ok, 1 V1, 2 V2, 3 V3)
 *   anc <u16hex>              -> "<n> <end>,<end>,..."
 *   auth <bytehex>            -> "<status> <count> <vs>:<fid>,..." (0 ok, 1 empty, 2 incomplete, 3 malformed)
 *   chain <bytehex> <vs:fid,...|->  -> "1" | "0" (pinned chain equals the frame) | "x" (frame not ok)
 *   fix <temphex> <u16hex>    -> "1" | "0" | "na" (production build)
 *   sddl <u16hex>             -> "1 <ascii>" | "0"
 *   deadline <created> <now>  -> "1" | "0"
 *   ready <pid> <ct>          -> line
 *   usage                     -> line
 *   notauth <reason>          -> line
 *   pinned                    -> line (test variant only; "na" otherwise)
 *   refused <reason> <win32>  -> line
 *   unverifiable <win32>      -> line
 *   created <serial> <fileid> <ct> <n_anc> <links> <verify> <sddl|->  -> line
 *                               (ancestors k: serial = serial, file id = 0x10 + k)
 * Every line answer is printed as "<overflow> <text without its line feed>"
 * followed by "|<last byte as two hex digits>".
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../../native/win-workroot-helper/helper-pure.h"

#define MAX_IN 20000

static size_t parse_u16hex(const char *s, uint16_t *out, size_t cap) {
  if (strcmp(s, "-") == 0) return 0;
  size_t n = strlen(s);
  if (n % 4 != 0 || n / 4 > cap) {
    fprintf(stderr, "bad u16hex\n");
    exit(2);
  }
  for (size_t i = 0; i < n / 4; i++) {
    char tmp[5] = {s[4 * i], s[4 * i + 1], s[4 * i + 2], s[4 * i + 3], 0};
    out[i] = (uint16_t)strtoul(tmp, NULL, 16);
  }
  return n / 4;
}

static size_t parse_bytehex(const char *s, unsigned char *out, size_t cap) {
  if (strcmp(s, "-") == 0) return 0;
  size_t n = strlen(s);
  if (n % 2 != 0 || n / 2 > cap) {
    fprintf(stderr, "bad bytehex\n");
    exit(2);
  }
  for (size_t i = 0; i < n / 2; i++) {
    char tmp[3] = {s[2 * i], s[2 * i + 1], 0};
    out[i] = (unsigned char)strtoul(tmp, NULL, 16);
  }
  return n / 2;
}

static void print_line(const HpLine *l) {
  /* Without its line feed; the last byte is reported separately. */
  size_t n = l->len;
  unsigned last = n > 0 ? (unsigned)(unsigned char)l->data[n - 1] : 0u;
  printf("%d ", l->overflow);
  fwrite(l->data, 1, (n > 0 && l->data[n - 1] == '\n') ? n - 1 : n, stdout);
  printf("|%02x\n", last);
}

static void print_u16hex(const uint16_t *p, size_t n) {
  if (n == 0) printf("-");
  for (size_t i = 0; i < n; i++) printf("%04x", p[i]);
}

int main(void) {
  static char in[MAX_IN];
  static uint16_t a[MAX_IN];
  static unsigned char bytes[MAX_IN];
  while (fgets(in, sizeof in, stdin) != NULL) {
    size_t L = strlen(in);
    if (L > 0 && in[L - 1] == '\n') in[--L] = 0;
    char *save = NULL;
    char *op = strtok_r(in, " ", &save);
    if (op == NULL) continue;
    char *f1 = strtok_r(NULL, " ", &save);
    char *f2 = strtok_r(NULL, " ", &save);
    HpLine l;
    if (strcmp(op, "cmd") == 0) {
      size_t n = parse_u16hex(f1, a, MAX_IN);
      HpArgs args;
      if (hp_parse_cmdline(a, n, &args)) {
        printf("ok ");
        print_u16hex(args.path, args.path_len);
        printf(" %d %d\n", args.descriptor, args.fault);
      } else {
        printf("usage\n");
      }
    } else if (strcmp(op, "lex") == 0) {
      size_t n = parse_u16hex(f1, a, MAX_IN);
      printf("%d\n", hp_lexical(a, n));
    } else if (strcmp(op, "anc") == 0) {
      size_t n = parse_u16hex(f1, a, MAX_IN);
      size_t ends[HP_MAX_COMPONENTS];
      size_t c = hp_ancestor_ends(a, n, ends, HP_MAX_COMPONENTS);
      printf("%zu ", c);
      for (size_t i = 0; i < c; i++) printf(i == 0 ? "%zu" : ",%zu", ends[i]);
      printf("\n");
    } else if (strcmp(op, "auth") == 0) {
      size_t n = parse_bytehex(f1, bytes, MAX_IN);
      static HpAuth au;
      int st = hp_parse_auth(bytes, n, &au);
      printf("%d %zu", st, au.count);
      for (size_t i = 0; i < au.count; i++) printf(i == 0 ? " %x:%llx" : ",%x:%llx", (unsigned)au.anc[i].volume_serial, (unsigned long long)au.anc[i].file_id);
      printf("\n");
    } else if (strcmp(op, "chain") == 0) {
      size_t n = parse_bytehex(f1, bytes, MAX_IN);
      static HpAuth au;
      static HpAncestor obs[HP_MAX_COMPONENTS + 8];
      size_t m = 0;
      if (strcmp(f2, "-") != 0) {
        char *save2 = NULL;
        for (char *t = strtok_r(f2, ",", &save2); t != NULL && m < HP_MAX_COMPONENTS + 8; t = strtok_r(NULL, ",", &save2)) {
          char *colon = strchr(t, ':');
          if (colon == NULL) {
            fprintf(stderr, "bad chain\n");
            exit(2);
          }
          *colon = 0;
          obs[m].volume_serial = (uint32_t)strtoul(t, NULL, 16);
          obs[m].file_id = (uint64_t)strtoull(colon + 1, NULL, 16);
          m++;
        }
      }
      if (hp_parse_auth(bytes, n, &au) != HP_AUTH_OK) printf("x\n");
      else printf("%d\n", hp_chain_equal(&au, obs, m));
    } else if (strcmp(op, "fix") == 0) {
#ifdef BOARDROOM_WORKROOT_TESTING
      /* 005B.3F.2 (design R): the shape of a target under <local>. */
      static uint16_t b[MAX_IN];
      size_t tn = parse_u16hex(f1, a, MAX_IN);
      size_t n = parse_u16hex(f2, b, MAX_IN);
      printf("%d\n", hp_fixture_shape(a, tn, b, n));
#else
      (void)f2;
      printf("na\n");
#endif
    } else if (strcmp(op, "fixdesc") == 0) {
#ifdef BOARDROOM_WORKROOT_TESTING
      /* 005B.3F.2: may descriptor <f2> (its name) be created at shape <f1>? */
      int d = -1;
      for (int k = 0; k < HP_DESC_COUNT; k++)
        if (strcmp(HP_DESC_NAMES[k], f2) == 0) d = k;
      printf("%d\n", hp_fixture_descriptor_ok(atoi(f1), d));
#else
      (void)f2;
      printf("na\n");
#endif
    } else if (strcmp(op, "localagree") == 0) {
#ifdef BOARDROOM_WORKROOT_TESTING
      static uint16_t b2[MAX_IN];
      size_t an = parse_u16hex(f1, a, MAX_IN);
      size_t bn = parse_u16hex(f2, b2, MAX_IN);
      printf("%d %d\n", hp_fixture_local_ok(a, an), hp_fixture_local_agree(a, an, b2, bn));
#else
      (void)f2;
      printf("na\n");
#endif
    } else if (strcmp(op, "sddl") == 0) {
      size_t n = parse_u16hex(f1, a, MAX_IN);
      char out[HP_MAX_SDDL + 1u];
      if (hp_sddl_ascii(a, n, out, sizeof out)) printf("1 %s\n", out);
      else printf("0\n");
    } else if (strcmp(op, "deadline") == 0) {
      printf("%d\n", hp_within_deadline(strtoull(f1, NULL, 10), strtoull(f2, NULL, 10)));
    } else if (strcmp(op, "ready") == 0) {
      hp_msg_ready(&l, (uint32_t)strtoul(f1, NULL, 10), strtoull(f2, NULL, 10));
      print_line(&l);
    } else if (strcmp(op, "usage") == 0) {
      hp_msg_usage(&l);
      print_line(&l);
    } else if (strcmp(op, "notauth") == 0) {
      hp_msg_not_authorized(&l, f1);
      print_line(&l);
    } else if (strcmp(op, "pinned") == 0) {
#ifdef BOARDROOM_WORKROOT_TESTING
      hp_msg_pinned(&l);
      print_line(&l);
#else
      printf("na\n");
#endif
    } else if (strcmp(op, "refused") == 0) {
      hp_msg_refused(&l, f1, (uint32_t)strtoul(f2, NULL, 10));
      print_line(&l);
    } else if (strcmp(op, "unverifiable") == 0) {
      hp_msg_unverifiable(&l, (uint32_t)strtoul(f1, NULL, 10));
      print_line(&l);
    } else if (strcmp(op, "created") == 0) {
      char *f3 = f2 == NULL ? NULL : strtok_r(NULL, " ", &save);
      char *f4 = f3 == NULL ? NULL : strtok_r(NULL, " ", &save);
      char *f5 = f4 == NULL ? NULL : strtok_r(NULL, " ", &save);
      char *f6 = f5 == NULL ? NULL : strtok_r(NULL, " ", &save);
      char *f7 = f6 == NULL ? NULL : strtok_r(NULL, " ", &save);
      if (f7 == NULL) {
        fprintf(stderr, "created needs 7 fields\n");
        return 2;
      }
      static HpAncestor anc[HP_MAX_COMPONENTS + 5];
      size_t n_anc = strtoul(f4, NULL, 10);
      if (n_anc > HP_MAX_COMPONENTS + 5) n_anc = HP_MAX_COMPONENTS + 5;
      uint32_t serial = (uint32_t)strtoul(f1, NULL, 16);
      for (size_t k = 0; k < n_anc; k++) {
        anc[k].volume_serial = serial;
        anc[k].file_id = 0x10u + k;
      }
      hp_msg_created(&l, serial, strtoull(f2, NULL, 16), strtoull(f3, NULL, 10), anc, n_anc, (uint32_t)strtoul(f5, NULL, 10), f6, strcmp(f7, "-") == 0 ? "" : f7);
      print_line(&l);
    } else {
      fprintf(stderr, "unknown op %s\n", op);
      return 2;
    }
  }
  return 0;
}
