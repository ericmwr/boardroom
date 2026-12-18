/*
 * T41 driver (Assignment 004A.3, C-1): runs the launcher's real message
 * formatting code (native/win-job-launcher/launcher-msg.h) on the host and
 * prints every line it produces, with the inputs, one case per line:
 *
 *   name <TAB> kind <TAB> readable <TAB> moreData <TAB> bytes <TAB> assigned <TAB> listed <TAB> pid,pid,... <TAB> line
 *
 * test/m0a/t41-launcher-messages.test.ts compiles this file at -O0 and -O2
 * (plus a sanitizer build where available) and checks each line with
 * Boardroom's parser. No Windows API is involved; nothing is started.
 */
#include <stdio.h>
#include <string.h>

#include "../../native/win-job-launcher/launcher-msg.h"

static unsigned char buf[PIDLIST_BUFFER_BYTES];

static void set_u32(size_t off, uint32_t v) { memcpy(buf + off, &v, sizeof v); }
static void set_u64(size_t off, uint64_t v) { memcpy(buf + off, &v, sizeof v); }

/* Fills the raw list: header, then `stored` entries (as many as fit). */
static void fill(uint32_t assigned, uint32_t listed, const uint64_t *pids, size_t stored) {
  memset(buf, 0xAB, sizeof buf); /* garbage beyond the written entries */
  set_u32(0, assigned);
  set_u32(4, listed);
  for (size_t i = 0; i < stored && i < PIDLIST_CAPACITY; i++) set_u64(PIDLIST_HEADER_BYTES + i * PIDLIST_ENTRY_BYTES, pids[i]);
}

static const char *const REASONS[] = {"cancelled", "timed_out", "attempt-end", "shutdown"};
static unsigned case_no = 0;

static void emit(const char *name, int readable, int more, size_t bytes, uint32_t assigned, uint32_t listed, const uint64_t *pids, size_t stored) {
  fill(assigned, listed, pids, stored);
  PidListQuery q = {buf, bytes, readable, more};
  for (int kind = 0; kind < 2; kind++) {
    Line l;
    if (kind == 0) msg_terminating(&l, REASONS[case_no % 4], assigned, &q);
    else msg_job_not_empty(&l, assigned == 0 ? 1 : assigned, 5000, &q);
    printf("%s\t%s\t%d\t%d\t%zu\t%u\t%u\t", name, kind == 0 ? "terminating" : "job-not-empty", readable, more, bytes, assigned, listed);
    for (size_t i = 0; i < stored && i < PIDLIST_CAPACITY; i++) printf(i == 0 ? "%llu" : ",%llu", (unsigned long long)pids[i]);
    printf("\t%s\t%d\n", l.data, l.overflow);
  }
  case_no++;
}

int main(void) {
  static uint64_t pids[200];
  char name[64];
  /* Consistent lists of 0 to 65 members (65 is one more than may be reported). */
  for (uint32_t n = 0; n <= 65; n++) {
    for (uint32_t i = 0; i < n; i++) pids[i] = 40000u + i * 7u;
    snprintf(name, sizeof name, "members-%u", n);
    emit(name, 1, 0, sizeof buf, n, n, pids, n);
  }
  /* Largest PID values: the longest possible line. */
  for (uint32_t i = 0; i < 65; i++) pids[i] = 4294967295u - i;
  emit("max-pid-values-64", 1, 0, sizeof buf, 64, 64, pids, 64);
  emit("max-pid-values-65", 1, 0, sizeof buf, 65, 65, pids, 65);
  /* More members than the buffer holds: ERROR_MORE_DATA, list filled as far as it fits. */
  for (uint32_t i = 0; i < 65; i++) pids[i] = 50000u + i;
  emit("more-data-100", 1, 1, sizeof buf, 100, 65, pids, 65);
  emit("more-data-listed-0", 1, 1, sizeof buf, 5, 0, pids, 0);
  /* Unreadable or too-short buffers. */
  emit("query-failed", 0, 0, sizeof buf, 3, 3, pids, 3);
  emit("buffer-4-bytes", 1, 0, 4, 3, 3, pids, 0);
  emit("header-only-claims-2", 1, 0, PIDLIST_HEADER_BYTES, 2, 2, pids, 0);
  emit("buffer-ends-mid-entry", 1, 0, PIDLIST_HEADER_BYTES + 2 * PIDLIST_ENTRY_BYTES + 3, 3, 3, pids, 3);
  /* Inconsistent counts. */
  emit("listed-exceeds-buffer", 1, 0, sizeof buf, 1000, 1000, pids, 65);
  emit("listed-max-u32", 1, 0, sizeof buf, 0xFFFFFFFFu, 0xFFFFFFFFu, pids, 65);
  emit("assigned-below-listed", 1, 0, sizeof buf, 1, 3, pids, 3);
  emit("assigned-above-listed", 1, 0, sizeof buf, 4, 3, pids, 3);
  /* Invalid entries. */
  uint64_t bad1[3] = {41000u, 0u, 41002u};
  emit("pid-zero", 1, 0, sizeof buf, 3, 3, bad1, 3);
  uint64_t bad2[3] = {41000u, 0x100000000ull, 41002u};
  emit("pid-above-u32", 1, 0, sizeof buf, 3, 3, bad2, 3);
  /* job-empty, for completeness. */
  Line l;
  msg_job_empty(&l, 4294967295u, 4294967295u);
  printf("job-empty-max\tjob-empty\t1\t0\t0\t0\t0\t\t%s\t%d\n", l.data, l.overflow);
  return 0;
}
