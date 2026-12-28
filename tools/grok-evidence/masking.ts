/**
 * Turns one log line into words that cannot carry anything private (013C, A-057-01).
 *
 * A word is shown only when the WHOLE word is on one of the fixed lists below.
 * There is no pattern for names: an unknown method, module, service, error
 * name, number, address or any other word becomes "…". Text in quotes and
 * everything from a path on is dropped. What is lost that way still counts in
 * the fixed categories (authentication, connection, time, retry, ...), which
 * never contain a word of the line.
 *
 * Adding an entry needs a review: it must be a general technical word or a name
 * from the reviewed program or its platform, never something seen in a report.
 */
import { errorSigns } from '../../src/m0/output-signs.ts';

const WORDS = new Set((
  'abort aborted accept accepted account ack acknowledge acknowledged agent alive already answer api attach attached attempt attempts auth authenticated authorization available '
  + 'backend backoff bad bearer bidi blocked body buffer busy call called calls cancel cancelled canceled cannot certificate channel client close closed cloud code commit completed config configured connect connected connecting connection could credential credentials '
  + 'daemon dashboard deadline delay denied dial did discarded disconnected dispatch dispose dns does done dropped due during empty end ended error errors event events exceeded exhausted exit exited expired '
  + 'after before by for fail failed failing failure fallback fetch fetched finish finished first forbidden frame frames from gateway goaway grpc handshake hang header headers headless heartbeat held host http idle ignored '
  + 'goal in inference init initialized input internal invalid is kept late launch lease level limit limited list listen load loaded local lock locked login lost managed message metadata method min missing mode model models '
  + 'network never no not of on open opened opening opted out over pending permission ping plan poll polling pool preflight privacy probe process prompt protocol proxy pull push queue queued quota '
  + 'rate reached read ready reason received reconnect reconnected reconnecting refresh refreshed refused reject rejected remote request requests required reset resolve resolved resource response restart resume retried retries retry retrying rpc run runs '
  + 'sandbox seconds send sending sent server service session sessions set settings shell shutdown sign signed signal skill skills skipped slow socket spawn sse stall stalled start started starting startup state status still stop stopped storage store stream streaming streams stuck subscription sync synced '
  + 'task the timed timeout timeouts tls to token tokens too transient transport trust trusted turn unary unauthenticated unauthorized unavailable unexpected unhandled unified unknown unreachable unresolved unsupported until update upgrade upload usage '
  + 'version wait waited waiting warn warning was websocket while with without worker workspace write writer yet'
).split(' '));
/** Written with a sign inside; shown only when complete. */
const COMPOUNDS = new Set([
  'http/1.1', 'http/2', 'keep-alive', 'mid-stream', 'rate-limit', 'rate-limited', 'sign-in', 'signed-in', 'timed-out', 'time-out',
  'agent-harness', 'agent-host-daemon', 'agent-store', 'ai-code-tracking', 'host-server-client', 'managed-skills',
]);
const STATUS = new Set(['400', '401', '402', '403', '404', '408', '409', '412', '413', '421', '426', '429', '500', '501', '502', '503', '504', '520', '522', '524']);
/** Error names of Node.js, its HTTP/2 part, TLS and Windows sockets. */
const SYSTEM_ERRORS = new Set((
  'EACCES EADDRINUSE EADDRNOTAVAIL EAI_AGAIN EAI_FAIL EBUSY ECANCELED ECONNABORTED ECONNREFUSED ECONNRESET EEXIST EHOSTDOWN EHOSTUNREACH EINVAL EIO EMFILE ENETDOWN ENETRESET ENETUNREACH ENOENT ENOMEM ENOSPC ENOTCONN ENOTDIR ENOTEMPTY ENOTFOUND EPERM EPIPE EPROTO ETIMEDOUT '
  + 'ERR_CANCELED ERR_HTTP2_ERROR ERR_HTTP2_GOAWAY_SESSION ERR_HTTP2_INVALID_SESSION ERR_HTTP2_INVALID_STREAM ERR_HTTP2_PING_CANCEL ERR_HTTP2_SESSION_ERROR ERR_HTTP2_SETTINGS_CANCEL ERR_HTTP2_SOCKET_UNBOUND ERR_HTTP2_STREAM_CANCEL ERR_HTTP2_STREAM_ERROR ERR_NETWORK ERR_SOCKET_CLOSED '
  + 'ERR_SSL_WRONG_VERSION_NUMBER ERR_STREAM_DESTROYED ERR_STREAM_PREMATURE_CLOSE ERR_STREAM_WRITE_AFTER_END ERR_TLS_CERT_ALTNAME_INVALID ERR_TLS_HANDSHAKE_TIMEOUT '
  + 'NGHTTP2_CANCEL NGHTTP2_CONNECT_ERROR NGHTTP2_ENHANCE_YOUR_CALM NGHTTP2_FLOW_CONTROL_ERROR NGHTTP2_FRAME_SIZE_ERROR NGHTTP2_HTTP_1_1_REQUIRED NGHTTP2_INADEQUATE_SECURITY NGHTTP2_INTERNAL_ERROR NGHTTP2_NO_ERROR NGHTTP2_PROTOCOL_ERROR NGHTTP2_REFUSED_STREAM NGHTTP2_SETTINGS_TIMEOUT NGHTTP2_STREAM_CLOSED '
  + 'CERT_HAS_EXPIRED CERT_NOT_YET_VALID CERT_UNTRUSTED DEPTH_ZERO_SELF_SIGNED_CERT SELF_SIGNED_CERT_IN_CHAIN UNABLE_TO_GET_ISSUER_CERT UNABLE_TO_GET_ISSUER_CERT_LOCALLY UNABLE_TO_VERIFY_LEAF_SIGNATURE '
  + 'UND_ERR_BODY_TIMEOUT UND_ERR_CONNECT_TIMEOUT UND_ERR_HEADERS_TIMEOUT UND_ERR_SOCKET'
).split(' '));
/** Error classes and service calls named in the reviewed Grok Build 2.0.25. */
const PROGRAM_NAMES = new Set((
  'AbortError AuthNetworkError BodyTimeoutError CancelledError ConnectError ConnectTimeoutError ConnectionError GatewayRateLimitedError GatewayResponseTimeoutError HeadersTimeoutError InferenceStreamError NonRetriableError RequestAbortedError RequestRetryError RetriableError RetryExhaustedError ServiceTokenExpiredError SocketError StreamIdleTimeoutError TimeoutError TypeError '
  + 'AttachSession AvailableModels BidiAppend CreateSession GetManagedSkills GetUsableModels GetUserPrivacyMode RunSSE SendAction ShutdownDaemon'
).split(' '));

/** Everything a report can show of a log line, apart from the categories and "…". */
export const VOCABULARY: ReadonlySet<string> = new Set([...WORDS, ...COMPOUNDS, ...STATUS, ...SYSTEM_ERRORS, ...PROGRAM_NAMES]);

export const TROUBLE = /error|fail|timed?[ -]?out|deadline|retry|retries|warn|refus|denied|forbidden|unauth|closed|reset|unavailable|stall|abort|exceed|exhaust|waiting|limit|goaway|panick|unhandled|not acknowledge/i;
export const MAX_LINE = 600;
/** Longer structured lines are not taken apart. */
const MAX_JSON = 64 * 1024;
/** The only fields of a structured line that are looked at. */
const FIELDS = ['lvl', 'level', 'msg', 'message', 'code', 'status', 'reason', 'error', 'err'] as const;

/** The part of a line that describes what happened; empty for a structured line that cannot be read. */
export function logText(line: string): string {
  if (!line.trimStart().startsWith('{')) return line.slice(0, MAX_LINE);
  let v: unknown;
  try {
    v = line.length > MAX_JSON ? null : JSON.parse(line);
  } catch {
    return '';
  }
  const parts: string[] = [];
  const add = (o: unknown, depth: number): void => {
    if (typeof o !== 'object' || o === null) return;
    const r = o as Record<string, unknown>;
    for (const f of FIELDS) {
      if (typeof r[f] === 'string' || typeof r[f] === 'number') parts.push(String(r[f]));
      else if (depth > 0) add(r[f], depth - 1);
    }
    if (depth > 0) for (const f of ['ctx', 'fields']) add(r[f], depth - 1);
  };
  add(v, 2);
  return parts.join(' ; ').slice(0, MAX_LINE);
}

/** The entry of a fixed list that equals the word, or null. The list's own spelling is returned, never the line's. */
function listed(word: string): string | null {
  const low = word.toLowerCase();
  if (WORDS.has(low) || COMPOUNDS.has(low)) return low;
  return STATUS.has(word) || SYSTEM_ERRORS.has(word) || PROGRAM_NAMES.has(word) ? word : null;
}

/** What may be shown of a line's text: words of the fixed lists, then its fixed categories. Null when fewer than `least` words and no category are left. */
export function mask(text: string, least = 2): string | null {
  const plain = text.slice(0, MAX_LINE)
    .replace(/["`][^"`]*(?:["`]|$)/g, ' … ').replace(/(^|[\s:=([])'[^']*(?:'|$)/g, '$1 … ')
    .replace(/\bhttps?:\/\/\S+/gi, ' … ');
  const out: string[] = [];
  let known = 0;
  for (const chunk of plain.split(/\s+/)) {
    const word = chunk.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    const shown = listed(word);
    if (shown !== null && !/[\\/]/.test(chunk.replace(word, ''))) {
      out.push(shown);
      known++;
      continue;
    }
    if (chunk !== '' && out.at(-1) !== '…') out.push('…');
    // A path can contain spaces, so nothing after its beginning is trusted. "2/5" is a count.
    if (/[\\/]/.test(chunk) && !/^\W*\d+\/\d+\W*$/.test(chunk)) break;
  }
  const signs = errorSigns(text);
  if (known < least && signs.length === 0) return null;
  return [...(known < least ? ['…'] : out.slice(0, 40)), ...(signs.length > 0 ? [`{${signs.join(', ')}}`] : [])].join(' ');
}

/** When a line was written, from its own time stamp; null without one. */
export function lineTime(line: string): number | null {
  const m = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:?\d{2})/.exec(line.slice(0, MAX_LINE));
  if (m !== null) {
    const t = Date.parse(m[0].replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1'));
    return Number.isNaN(t) ? null : t;
  }
  const n = /"(?:ts|time|timestamp)"\s*:\s*(1\d{12})\b/.exec(line.slice(0, MAX_LINE));
  return n === null ? null : Number(n[1]);
}
