/**
 * Turns one log line into words that cannot carry anything private (013C).
 *
 * Only words of the fixed list below, error names of the operating system and
 * of Node.js, HTTP status numbers and the program's own type and module names survive;
 * every other word, number, address, path or name becomes "…". So a line can
 * say "stream … reset … retry", never what a question, an answer, an account
 * or a folder is called.
 */

const WORDS = new Set((
  'abort aborted accept accepted account ack acknowledge acknowledged agent alive already answer api attach attached attempt attempts auth authenticated authorization available '
  + 'backend backoff bad bearer bidi blocked body buffer busy call called calls cancel cancelled canceled cannot certificate channel client close closed cloud code commit completed config configured connect connected connecting connection could credential credentials '
  + 'daemon dashboard deadline delay denied dial did discarded disconnected dispatch dispose dns does done dropped due during empty end ended error errors event events exceeded exhausted exit exited expired '
  + 'after before by for fail failed failing failure fallback fetch fetched finish finished first forbidden frame frames from gateway goaway grpc handshake hang header headers headless heartbeat held host http http1 http2 idle ignored '
  + 'goal in inference init initialized input internal invalid is kept late launch lease level limit limited list listen load loaded local lock locked login loop lost main managed max message metadata method min missing mode model models '
  + 'network never no not of on open opened opening opted out over pending permission ping plan poll polling pool preflight privacy privacymode probe process prompt protocol proxy pull push queue queued quota '
  + 'rate reached read ready reason received reconnect reconnected reconnecting refresh refreshed refused reject rejected remote request requests required reset resolve resolved resource response restart resume retried retries retry retrying rpc run runs '
  + 'sandbox seconds send sending sent server service session sessions set settings shell shutdown sign signed signal skill skills skipped slow socket spawn sse stall stalled start started starting startup state status still stop stopped storage store stream streaming streams stuck subscription sync synced '
  + 'task the timed timeout timeouts tls to token tokens too transient transport trust trusted turn unary unauthenticated unauthorized unavailable unexpected unhandled unified unknown unreachable unresolved unsupported until update upgrade upload usage '
  + 'version wait waited waiting warn warning was websocket while with without worker workspace write writer yet'
).split(' '));
const STATUS = new Set(['400', '401', '402', '403', '404', '408', '409', '412', '413', '421', '426', '429', '500', '501', '502', '503', '504', '520', '522', '524']);
const SYSTEM_ERROR = /^(?:E[A-Z]{3,20}|ERR_[A-Z0-9_]{3,50}|NGHTTP2_[A-Z_]{3,40}|CERT_[A-Z_]{3,40})$/;
/** Source modules of the program itself, as its structured log lines name them. */
const MODULE = /^xai_(?:grok|agent|tty|fast)_[a-z_]{2,50}$/;
const TYPE_NAME = /^[A-Z][A-Za-z]{2,40}(?:Service|Error|Exception|Timeout)$/;

export const TROUBLE = /error|fail|timed?[ -]?out|deadline|retry|retries|warn|refus|denied|forbidden|unauth|closed|reset|unavailable|stall|abort|exceed|exhaust|waiting|limit|goaway|panick|unhandled|not acknowledge/i;
export const MAX_LINE = 600;

/** The words that may be shown, or null when fewer than two remain. */
export function mask(line: string): string | null {
  const out: string[] = [];
  let known = 0;
  let method = false;
  for (const m of line.slice(0, MAX_LINE).matchAll(/[A-Za-z][A-Za-z0-9_]*|\d+/g)) {
    const w = m[0];
    // Directly after "[rpc] " the program names the method it called.
    const shown = WORDS.has(w.toLowerCase()) || STATUS.has(w) || SYSTEM_ERROR.test(w) || TYPE_NAME.test(w) || MODULE.test(w) || (method && /^[A-Za-z]{3,40}$/.test(w));
    method = w === 'rpc' && line[m.index - 1] === '[';
    if (shown) {
      out.push(w);
      known++;
    } else if (out.at(-1) !== '…') out.push('…');
  }
  return known < 2 ? null : out.slice(0, 40).join(' ');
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
