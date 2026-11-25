// Direct links between players: a WebRTC data channel from every guest to the host. The relay
// (or any other transport, `signal`) stays in use to find each other and as the fallback: a
// message goes direct when its link is open and through the relay otherwise, so play starts
// at once and survives a link that drops or cannot be made at all (strict NATs need a TURN
// server, which there is none of).
//
// The guest makes the offer. Candidates are gathered before the description is sent (no
// trickle), so one message each way does it. A link that hears nothing for a while is dropped
// and the guest offers anew; a host page that (re)starts tells the guests to offer again.
//
// The channel is reliable but unordered: the session numbers what it sends and puts it back in
// order, and a lost packet does not hold up the ones behind it. Messages may now and then
// arrive twice (by both ways while a link comes up); the session takes that in its stride.
const ICE_SERVERS = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }],
  OFFER_EVERY = 8000, // ms between a guest's offers while it has no link
  QUIET = 2000, // ms without a word on an open link before it counts as lost
  GATHER_TIMEOUT = 2000, // ms to collect candidates before the description goes anyway
  RELAY_SEEN = 3000, // ms a guest heard through the relay is still sent broadcasts that way
  MAX_DIRECT = 60000, // characters; longer messages (a long replay log) take the relay
  CHECK_EVERY = 500;

export function rtcTransport(signal, { id, host, iceServers = ICE_SERVERS } = {}) {
  if (typeof RTCPeerConnection !== 'function') return signal;
  const transport = { onmessage: null, onopen: null },
    links = new Map(), // peer id (the host for a guest) -> { pc, channel, heard, attempt }
    relayed = new Map(); // host: guest id -> when it was last heard through the relay
  let attempt = 0,
    lastOffer = -Infinity,
    greeted = false,
    closed = false;
  const now = () => performance.now();
  const open = (link) => link?.channel?.readyState === 'open';
  Object.defineProperty(transport, 'connected', { get: () => signal.connected });
  // Guest: the link to the host is up. Host: how many guests have one.
  Object.defineProperty(transport, 'direct', {
    get: () => (host ? [...links.values()].filter(open).length : open(links.get(''))),
  });

  const drop = (peer) => {
    const link = links.get(peer);
    if (!link) return;
    links.delete(peer);
    link.channel?.close();
    link.pc.close();
  };
  const watch = (peer, link, channel) => {
    link.channel = channel;
    channel.onopen = () => (link.heard = now());
    channel.onmessage = ({ data }) => {
      link.heard = now();
      let message;
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
      transport.onmessage?.(message, host ? peer : from);
    };
    channel.onclose = () => links.get(peer) === link && drop(peer);
  };
  const connection = (peer) => {
    drop(peer);
    const pc = new RTCPeerConnection({ iceServers }),
      link = { pc, channel: null, heard: now(), attempt };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && links.get(peer) === link) drop(peer);
    };
    links.set(peer, link);
    return link;
  };
  // Resolves once the candidates are gathered, or when it has taken long enough.
  const gathered = (pc) =>
    new Promise((resolve) => {
      if (pc.iceGatheringState === 'complete') return resolve();
      const timer = setTimeout(resolve, GATHER_TIMEOUT);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState !== 'complete') return;
        clearTimeout(timer);
        resolve();
      });
    });

  // Guest: the host's id as the relay names it, learned from its first message.
  let from = '';
  async function offer() {
    lastOffer = now();
    const n = ++attempt,
      link = connection(''),
      pc = link.pc;
    watch('', link, pc.createDataChannel('game', { ordered: false }));
    try {
      await pc.setLocalDescription();
      await gathered(pc);
      if (links.get('') !== link) return;
      signal.send({ type: 'rtc', offer: pc.localDescription.sdp, n });
    } catch {
      if (links.get('') === link) drop('');
    }
  }
  async function answer(peer, sdp, n) {
    const link = connection(peer),
      pc = link.pc;
    pc.ondatachannel = ({ channel }) => watch(peer, link, channel);
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await pc.setLocalDescription();
      await gathered(pc);
      if (links.get(peer) !== link) return;
      signal.send({ type: 'rtc', answer: pc.localDescription.sdp, n }, peer);
    } catch {
      if (links.get(peer) === link) drop(peer);
    }
  }

  signal.onmessage = (message, peer) => {
    if (host) relayed.set(peer, now());
    else from = peer;
    if (message?.type !== 'rtc') return transport.onmessage?.(message, peer);
    if (host) {
      if (typeof message.offer === 'string') answer(peer, message.offer, message.n);
    } else if (message.hi) {
      // The host page started afresh: whatever link there was is gone with the old one.
      offer();
    } else if (typeof message.answer === 'string') {
      const link = links.get('');
      if (link && message.n === attempt && link.pc.signalingState === 'have-local-offer')
        link.pc.setRemoteDescription({ type: 'answer', sdp: message.answer }).catch(() => {});
    }
  };
  const started = () => {
    if (host) {
      // Once per page: a relay reconnect keeps the links that are up.
      if (!greeted) signal.send({ type: 'rtc', hi: true });
      greeted = true;
    } else if (!open(links.get(''))) offer();
  };
  signal.onopen = () => {
    started();
    transport.onopen?.();
  };
  if (signal.connected) setTimeout(started);

  const timer = setInterval(() => {
    const time = now();
    for (const [peer, link] of links) if (open(link) && time - link.heard > QUIET) drop(peer);
    if (!host && signal.connected && !open(links.get('')) && time - lastOffer >= OFFER_EVERY)
      offer();
  }, CHECK_EVERY);

  const direct = (link, text) => {
    if (!open(link) || text.length > MAX_DIRECT) return false;
    try {
      link.channel.send(text);
      return true;
    } catch {
      return false;
    }
  };
  transport.send = (message, to) => {
    if (closed) return;
    const text = JSON.stringify(message);
    if (!host) return direct(links.get(''), text) || signal.send(message);
    if (to !== undefined) return direct(links.get(to), text) || signal.send(message, to);
    // To everybody: direct where a link is up, and through the relay while any guest heard
    // that way lately has none (the ones with a link may get it twice).
    let missing = false;
    for (const [peer, link] of links) if (!direct(link, text)) missing ||= relayed.has(peer);
    const time = now();
    for (const [peer, seen] of relayed) {
      if (time - seen > RELAY_SEEN) relayed.delete(peer);
      else if (!open(links.get(peer))) missing = true;
    }
    if (missing || !links.size) signal.send(message);
  };
  transport.close = () => {
    closed = true;
    clearInterval(timer);
    for (const peer of [...links.keys()]) drop(peer);
    signal.close?.();
  };
  return transport;
}
