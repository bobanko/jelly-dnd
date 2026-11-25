// Network play through the relay (relay/src/index.js): a WebSocket per machine. A frame is
// "<to>\n<json>" on the way out and "<from>\n<json>" on the way in. The socket reconnects by
// itself; what was said meanwhile is lost, and the session asks for it again.
//
// A socket can die without a word: a page hidden for a while, a laptop asleep, a network that
// changed. Such a socket still looks open, and everything sent to it is lost. So the transport
// pings the relay (which answers "pong" without waking up) and starts afresh when nothing comes
// back for a while; and it does not wait for a timer when the page comes back into view or the
// network returns: a timer in a hidden page may have been put off for minutes.
const RETRY_AFTER = 1000,
  PING_EVERY = 5000,
  DEAD_AFTER = 12000, // ms without a frame, pongs included, before the socket counts as dead
  STALE_AFTER = 10000; // ms hidden after which the socket is replaced on coming back

export function wsTransport(relay, room, id, host) {
  const transport = { onmessage: null, onopen: null, connected: false },
    url = relay.replace(/\/+$/, '') + '/room/' + room + '?id=' + id + (host ? '&host=1' : '');
  let socket,
    closed = false,
    retry = null,
    heard = 0,
    lastPing = 0,
    // Relays deployed before the ping was added never answer it: no pong, no dead-socket check.
    answers = false,
    hiddenSince = null;
  const now = () => performance.now();
  const connect = () => {
    clearTimeout(retry);
    retry = null;
    const current = new WebSocket(url);
    socket = current;
    heard = lastPing = now();
    current.onopen = () => {
      if (socket !== current) return;
      transport.connected = true;
      transport.onopen?.();
    };
    current.onmessage = ({ data }) => {
      if (socket !== current) return;
      heard = now();
      if (data === 'pong') return (answers = true);
      const split = data.indexOf('\n');
      if (split >= 0)
        transport.onmessage?.(JSON.parse(data.slice(split + 1)), data.slice(0, split));
    };
    current.onclose = () => {
      if (socket !== current) return;
      transport.connected = false;
      if (!closed) retry ??= setTimeout(connect, RETRY_AFTER);
    };
  };
  // Leaves the old socket behind (the relay closes it once the new one arrives) and opens anew.
  const renew = () => {
    if (closed) return;
    const old = socket;
    socket = null;
    transport.connected = false;
    try {
      old?.close();
    } catch {}
    connect();
  };
  const check = () => {
    if (closed || !socket) return;
    const time = now();
    if (socket.readyState === WebSocket.OPEN) {
      if (answers && time - heard > DEAD_AFTER) return renew();
      if (time - lastPing >= PING_EVERY) {
        lastPing = time;
        socket.send('ping');
      }
    } else if (socket.readyState === WebSocket.CLOSED && !retry) connect();
  };
  const timer = setInterval(check, 1000);
  const revive = () => {
    if (closed) return;
    if (socket?.readyState !== WebSocket.OPEN || (answers && now() - heard > PING_EVERY * 1.5))
      renew();
    else check();
  };
  const visibility = () => {
    if (document.hidden) return (hiddenSince = now());
    const away = hiddenSince === null ? 0 : now() - hiddenSince;
    hiddenSince = null;
    if (away > STALE_AFTER) renew();
    else revive();
  };
  globalThis.document?.addEventListener('visibilitychange', visibility);
  globalThis.addEventListener?.('online', renew);
  globalThis.addEventListener?.('pageshow', revive);
  transport.send = (message, to) => {
    if (socket?.readyState === WebSocket.OPEN)
      socket.send((to ?? '') + '\n' + JSON.stringify(message));
    else check();
  };
  transport.close = () => {
    closed = true;
    clearInterval(timer);
    clearTimeout(retry);
    globalThis.document?.removeEventListener('visibilitychange', visibility);
    globalThis.removeEventListener?.('online', renew);
    globalThis.removeEventListener?.('pageshow', revive);
    socket?.close();
  };
  connect();
  return transport;
}
