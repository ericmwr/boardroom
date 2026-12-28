/**
 * Which connection Grok's background service reports in its own log files
 * (Assignment 013D). Only lines of the exact form written by the reviewed
 * Grok Build 2.0.25 count, and only values of the fixed lists below are
 * returned. A setting Boardroom requests is not evidence of its use; these
 * lines are. Without them the connection stays unknown.
 */
const MODES: Readonly<Record<string, string>> = {
  http2: 'HTTP/2', http1_sse: 'HTTP/1.1 (event stream)', http1_poll: 'HTTP/1.1 (polling)', websocket: 'WebSocket',
};
const REASONS: Readonly<Record<string, string>> = {
  client_disabled: 'as requested by this computer', client_session_fallback: 'after a failed connection', server_force_all: 'required by the service', server_force_bidi: 'required by the service', none: 'no reason for HTTP/1.1',
};

/** A fixed sentence for a line about the connection, or null. */
export function transportSeen(text: string): string | null {
  const built = /\[AiConnectTransportHandler\] transports rebuilt \([a-z0-9_]{1,40}\): [a-z0-9_]{1,20} -> ([a-z0-9_]{1,20}), http1 reason ([a-z0-9_]{1,40})/.exec(text);
  if (built !== null) return `prepared for ${Object.hasOwn(MODES, built[1]!) ? MODES[built[1]!] : 'another kind of connection'}, ${Object.hasOwn(REASONS, built[2]!) ? REASONS[built[2]!] : 'another reason'}`;
  if (/\[TransportFactory\] HTTP protocol kill switch flipped: /.test(text)) return 'changed to an older HTTP version after a connection problem';
  if (/\[HttpProtocolSessionFallback\] \S{1,40} fallback applied /.test(text)) return 'fell back to an older HTTP version';
  if (/stays on HTTP\/2 because its manifest does not record capabilities\.http_compatibility/.test(text)) return 'the requested HTTP version was not supported';
  return null;
}
