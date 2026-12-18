/*
 * launcher-msg.h: control-channel message formatting for
 * boardroom-job-launcher.exe (Assignment 004A.3, correction C-1).
 *
 * This header has no Windows dependency on purpose: the launcher includes it
 * for the real messages, and test T41 compiles the very same code with the
 * cloud's host compiler (optimized and unoptimized) to check every line the
 * launcher can produce against Boardroom's parser.
 *
 * Windows run 3 defect (RC-1): the job's process-ID list was read through the
 * one-element array JOBOBJECT_BASIC_PROCESS_ID_LIST.ProcessIdList[1]. Reading
 * past element 0 of a declared [1] array is undefined behaviour, and GCC -O2
 * compiled the loop for one element only, producing malformed JSON whenever
 * the job held two or more processes. The list is now read from a raw byte
 * buffer with explicit bounds checks and memcpy, never by array indexing.
 *
 * Raw layout of JOBOBJECT_BASIC_PROCESS_ID_LIST on 64-bit Windows:
 *   offset 0: DWORD NumberOfAssignedProcesses
 *   offset 4: DWORD NumberOfProcessIdsInList
 *   offset 8: ULONG_PTR ProcessIdList[NumberOfProcessIdsInList] (8 bytes each)
 * All fields are little-endian.
 */
#ifndef BOARDROOM_LAUNCHER_MSG_H
#define BOARDROOM_LAUNCHER_MSG_H

#include <stddef.h>
#include <stdint.h>

#define MSG_MAX_LINE 1024u
#define MSG_MAX_REPORTED_PIDS 64u
#define PIDLIST_HEADER_BYTES 8u
#define PIDLIST_ENTRY_BYTES 8u
/* Room for one entry more than is reported, so a 65th member is seen as truncation. */
#define PIDLIST_CAPACITY (MSG_MAX_REPORTED_PIDS + 1u)
#define PIDLIST_BUFFER_BYTES (PIDLIST_HEADER_BYTES + PIDLIST_CAPACITY * PIDLIST_ENTRY_BYTES)

/* Provided by the C runtime on the host, and by launcher.c on Windows. */
void *memcpy(void *dst, const void *src, size_t n);

/* Bounded output buffer for one control message. Overflow marks it invalid. */
typedef struct {
  char data[MSG_MAX_LINE + 1];
  size_t len;
  int overflow;
} Line;

static void line_init(Line *l) {
  l->len = 0;
  l->overflow = 0;
  l->data[0] = '\0';
}

static void put_str(Line *l, const char *s) {
  while (*s != '\0') {
    if (l->len >= MSG_MAX_LINE) {
      l->overflow = 1;
      return;
    }
    l->data[l->len++] = *s++;
  }
  l->data[l->len] = '\0';
}

static void put_u64(Line *l, uint64_t v) {
  char tmp[24];
  int i = 0;
  do {
    tmp[i++] = (char)('0' + (int)(v % 10u));
    v /= 10u;
  } while (v != 0u && i < 23);
  char out[24];
  int j = 0;
  while (i > 0) out[j++] = tmp[--i];
  out[j] = '\0';
  put_str(l, out);
}

static void put_bool(Line *l, int b) { put_str(l, b ? "true" : "false"); }

static uint32_t rd_u32(const unsigned char *p) {
  uint32_t v;
  memcpy(&v, p, sizeof v);
  return v;
}

static uint64_t rd_u64(const unsigned char *p) {
  uint64_t v;
  memcpy(&v, p, sizeof v);
  return v;
}

/*
 * What a process-ID list query returned.
 *   readable    the query succeeded, or failed only with ERROR_MORE_DATA
 *   more_data   the query reported ERROR_MORE_DATA (the buffer was too small)
 */
typedef struct {
  const unsigned char *buf;
  size_t bytes;
  int readable;
  int more_data;
} PidListQuery;

/*
 * Appends ,"pids":[...],"pidsTotal":N|null,"pidsComplete":true|false
 *
 * pids        at most MSG_MAX_REPORTED_PIDS valid PIDs (1..4294967295)
 * pidsTotal   NumberOfAssignedProcesses, or null when the list is unreadable
 * pidsComplete true only when every assigned process is listed: the query
 *             succeeded without ERROR_MORE_DATA, the counts are consistent,
 *             every entry is inside the buffer and valid, and nothing was
 *             cut at MSG_MAX_REPORTED_PIDS. Anything else is reported as
 *             incomplete, never guessed.
 */
static void put_pid_list(Line *l, const PidListQuery *q) {
  if (!q->readable || q->buf == NULL || q->bytes < PIDLIST_HEADER_BYTES) {
    put_str(l, ",\"pids\":[],\"pidsTotal\":null,\"pidsComplete\":false");
    return;
  }
  uint32_t assigned = rd_u32(q->buf);
  uint32_t listed = rd_u32(q->buf + 4);
  /* Entries that physically fit in the buffer; no multiplication that can overflow. */
  size_t fit = (q->bytes - PIDLIST_HEADER_BYTES) / PIDLIST_ENTRY_BYTES;
  int complete = !q->more_data && listed == assigned;
  size_t usable = listed;
  if (usable > fit) {
    usable = fit;
    complete = 0;
  }
  put_str(l, ",\"pids\":[");
  uint32_t shown = 0;
  for (size_t i = 0; i < usable; i++) {
    uint64_t pid = rd_u64(q->buf + PIDLIST_HEADER_BYTES + i * PIDLIST_ENTRY_BYTES);
    if (pid == 0u || pid > 0xFFFFFFFFu) {
      complete = 0; /* invalid entry: never reported as a PID */
      continue;
    }
    if (shown == MSG_MAX_REPORTED_PIDS) {
      complete = 0; /* more members than one message may list */
      break;
    }
    if (shown > 0) put_str(l, ",");
    put_u64(l, pid);
    shown++;
  }
  put_str(l, "],\"pidsTotal\":");
  put_u64(l, assigned);
  put_str(l, ",\"pidsComplete\":");
  put_bool(l, complete);
}

/* {"t":"terminating","reason":R,"active":N,"pids":[...],"pidsTotal":N,"pidsComplete":B} */
static void msg_terminating(Line *l, const char *reason, uint32_t active, const PidListQuery *q) {
  line_init(l);
  put_str(l, "{\"t\":\"terminating\",\"reason\":\"");
  put_str(l, reason);
  put_str(l, "\",\"active\":");
  put_u64(l, active);
  put_pid_list(l, q);
  put_str(l, "}");
}

/* {"t":"job-not-empty","active":N,"ms":N,"pids":[...],"pidsTotal":N,"pidsComplete":B} */
static void msg_job_not_empty(Line *l, uint32_t active, uint32_t ms, const PidListQuery *q) {
  line_init(l);
  put_str(l, "{\"t\":\"job-not-empty\",\"active\":");
  put_u64(l, active);
  put_str(l, ",\"ms\":");
  put_u64(l, ms);
  put_pid_list(l, q);
  put_str(l, "}");
}

/* {"t":"job-empty","activeBefore":N,"ms":N} */
static void msg_job_empty(Line *l, uint32_t active_before, uint32_t ms) {
  line_init(l);
  put_str(l, "{\"t\":\"job-empty\",\"activeBefore\":");
  put_u64(l, active_before);
  put_str(l, ",\"ms\":");
  put_u64(l, ms);
  put_str(l, "}");
}

#endif
