import app from 'flarum/forum/app';
import ReadingState from './states/ReadingState';

/**
 * The presence protocol.
 *
 * Everything rides on flarum/realtime's existing `private-typing={id}` channel.
 * That channel is authorised server-side by `Discussion::whereVisibleTo($actor)`,
 * so its audience is exactly "everyone who can see this discussion" — precisely
 * the audience for a reading roster, with Flarum's full visibility semantics
 * enforced for us and no server-side code of our own.
 *
 * Realtime relays any `client-*` event on a private channel the connection is
 * already subscribed to (Websocket/Message.php::isAuthorizedClientEvent), with
 * no per-event allowlist — so these three events need no changes to realtime.
 *
 * Note realtime broadcasts client events with `broadcastToEveryoneExcept(sender)`:
 * we never receive our own events, which is why every client seeds itself into
 * its own roster locally.
 */
const EVENT_READING = 'client-reading';
const EVENT_HELLO = 'client-reading-hello';
const EVENT_BYE = 'client-reading-bye';

/**
 * How often we re-announce ourselves.
 *
 * Deliberately slow. The hello handshake is what fills a newcomer's roster, so
 * this only has to be a liveness backstop. Fan-out is O(n) per transmission,
 * hence O(n^2) per round across n readers — this interval is the single knob
 * governing cost. See README "Scale".
 */
const KEEPALIVE_MS = 30000;

/**
 * Watchdog cadence. Also the granularity at which we notice that realtime has
 * rebuilt its Pusher instance underneath us (Application.ts forceReconnect).
 */
const TICK_MS = 5000;

/**
 * Hello replies are spread across this window so that one person joining does
 * not make every existing reader transmit in the same tick.
 */
const HELLO_REPLY_JITTER_MS = 1500;

/**
 * Stable for the lifetime of the tab. Used instead of the real user id when the
 * user has opted out of disclosing their online status, so that an anonymous
 * reader is counted but never identified — sending the real id would defeat the
 * opt-out entirely.
 *
 * Being per-tab means one anonymous user in two tabs counts twice. That is the
 * privacy-preserving direction to err in, and it is why we do not derive this
 * from anything stable about the user.
 */
let anonToken = null;

function getAnonToken() {
  if (!anonToken) {
    anonToken = 'a' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  }

  return anonToken;
}

function channelName(discussionId) {
  return 'private-typing=' + discussionId;
}

/**
 * Whether this client should take part at all.
 *
 * Logged-in users only. Guests can technically pass the channel's auth (the
 * private branch of realtime's AuthController has no guest check), but they are
 * deliberately excluded: JS-executing crawlers would otherwise appear as
 * readers, and every guest on every discussion page would add a websocket plus
 * an auth round-trip. See README "Privacy model".
 */
function canParticipate() {
  return !!(app.session && app.session.user) && !!app.websocket && !app.forum.attribute('websocket.disallow_connection');
}

/**
 * How we describe ourselves on the wire.
 *
 * Respects core's `discloseOnline` preference, which already means "don't show
 * me as online" and is used by core to gate lastSeenAt. A user who set it to
 * false is counted but never named — the same treatment realtime's typing
 * indicator gives them.
 */
function selfIdentity() {
  const user = app.session.user;

  if (!user) return null;

  const preferences = user.preferences && user.preferences();

  if (preferences && preferences.discloseOnline === false) {
    return { id: getAnonToken(), name: null, avatarUrl: null, anon: true };
  }

  return {
    id: 'u' + user.id(),
    name: user.displayName(),
    avatarUrl: user.avatarUrl() || null,
    anon: false,
  };
}

/**
 * flarum/realtime's RealtimeState, if reachable.
 *
 * Resolved lazily through the module registry rather than imported: a top-level
 * import of another extension's module compiles to a `flarum.reg.get(...)` that
 * evaluates before the module exists. It is also not part of realtime's public
 * exports, so we treat it as a best-effort optimisation — {@link ReadingSession#tick}
 * detects reconnects on its own regardless.
 */
function realtimeState() {
  try {
    const module = flarum.reg.get('flarum-realtime', 'forum/RealtimeState');

    return (module && (module.default || module)) || null;
  } catch (e) {
    return null;
  }
}

class ReadingSession {
  constructor(discussionId) {
    this.discussionId = discussionId;
    this.state = new ReadingState();

    this.channel = null;
    this.pusherRef = null;
    this.handlers = null;

    this.tickTimer = null;
    this.replyTimer = null;
    this.lastTransmit = 0;

    this.disposeReconnect = null;
    this.onPageHide = null;
  }

  start() {
    if (!canParticipate()) return;

    // We never receive our own events back, so we are our own first entry.
    this.transmitLocally();

    this.bindChannel();

    this.tickTimer = setInterval(() => this.tick(), TICK_MS);

    const realtime = realtimeState();

    if (realtime && typeof realtime.onChannelsReconnected === 'function') {
      this.disposeReconnect = realtime.onChannelsReconnected(() => this.reacquire());
    }

    // `pagehide` fires on tab close and on bfcache suspend, where `unload` is
    // unreliable. Best-effort only — the TTL is what actually guarantees
    // departure.
    this.onPageHide = () => this.sendBye();
    window.addEventListener('pagehide', this.onPageHide);
  }

  bindChannel() {
    this.pusherRef = app.websocket;
    this.channel = app.websocket.subscribe(channelName(this.discussionId));

    this.handlers = {
      [EVENT_READING]: (data) => this.state.add(data),
      [EVENT_HELLO]: () => this.onHello(),
      [EVENT_BYE]: (data) => data && data.id && this.state.remove(data.id),
      'pusher:subscription_succeeded': () => this.onSubscribed(),
    };

    Object.keys(this.handlers).forEach((event) => this.channel.bind(event, this.handlers[event]));

    // pusher-js dedupes subscriptions by name, so we may be handed a channel
    // that is already live (the typing indicator subscribes to this same one) —
    // in which case the success event has already fired and will not fire again.
    if (this.channel.subscribed) this.onSubscribed();
  }

  unbindChannel() {
    if (this.channel && this.handlers) {
      Object.keys(this.handlers).forEach((event) => this.channel.unbind(event, this.handlers[event]));
    }

    // Deliberately NOT unsubscribing: this channel is shared with realtime's
    // typing indicator, and unsubscribing would break typing for the rest of
    // the page's life. Dropping our handlers is enough.
    this.channel = null;
    this.handlers = null;
  }

  onSubscribed() {
    this.announce();
    this.transmit();
  }

  /**
   * Ask everyone already here to identify themselves. This is what replaces the
   * member list a Pusher presence channel would have handed us on subscribe —
   * see the design doc for why presence channels are not available to us.
   */
  announce() {
    this.trigger(EVENT_HELLO, {});
  }

  /**
   * Reply to a newcomer's hello.
   *
   * Replies are coalesced: if one is already pending, that single transmission
   * serves every hello received in the window, because it is broadcast to the
   * whole channel rather than to the newcomer alone. So a burst of joins costs
   * one transmission per existing reader, not one per join.
   */
  onHello() {
    if (this.replyTimer) return;

    this.replyTimer = setTimeout(() => {
      this.replyTimer = null;
      this.transmit();
    }, Math.random() * HELLO_REPLY_JITTER_MS);
  }

  transmitLocally() {
    const identity = selfIdentity();

    if (!identity) return null;

    this.state.add(Object.assign({}, identity, { self: true }));

    return identity;
  }

  transmit() {
    const identity = this.transmitLocally();

    if (!identity) return;

    this.lastTransmit = Date.now();
    this.trigger(EVENT_READING, identity);
  }

  sendBye() {
    const identity = selfIdentity();

    if (identity) this.trigger(EVENT_BYE, { id: identity.id });
  }

  trigger(event, data) {
    if (this.channel && this.channel.subscribed) this.channel.trigger(event, data);
  }

  /**
   * Rebuild our binding if realtime replaced the Pusher instance.
   *
   * `forceReconnect` constructs a whole new Pusher rather than reconnecting the
   * old one, which leaves our channel object inert. Idempotent, so it is safe
   * for both the reconnect hook and the watchdog to call it.
   */
  reacquire() {
    if (!app.websocket || this.pusherRef === app.websocket) return;

    this.unbindChannel();

    // Whatever we accumulated may be arbitrarily stale — readers could have
    // left while the socket was down, and no bye would have reached us.
    this.state.reset();

    this.bindChannel();
  }

  tick() {
    this.reacquire();

    if (Date.now() - this.lastTransmit >= KEEPALIVE_MS) this.transmit();
  }

  stop() {
    this.sendBye();

    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.replyTimer) clearTimeout(this.replyTimer);
    if (this.disposeReconnect) this.disposeReconnect();
    if (this.onPageHide) window.removeEventListener('pagehide', this.onPageHide);

    this.unbindChannel();
    this.state.dispose();
  }
}

let current = null;

/**
 * Start (or keep) a presence session for a discussion, returning the state the
 * view should read. Switching discussions tears the previous session down first
 * so we always announce departure from the one we are leaving.
 */
export function startSession(discussionId) {
  if (current && current.discussionId === discussionId) return current.state;

  stopSession();

  current = new ReadingSession(discussionId);
  current.start();

  return current.state;
}

export function stopSession() {
  if (!current) return;

  current.stop();
  current = null;
}
