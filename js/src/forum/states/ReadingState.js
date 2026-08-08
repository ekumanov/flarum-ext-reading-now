/**
 * An entry is dropped this long after the last signal we received for it.
 *
 * 2.5x the keepalive interval, so a reader survives one dropped or delayed
 * beat before disappearing. Departures normally arrive as an explicit
 * `client-reading-bye`; this TTL is the backstop for the cases where no bye is
 * ever sent — a crashed tab, a closed laptop, a killed process.
 */
const EXPIRY_MS = 75000;

/**
 * Incoming signals are bursty — a hello makes every reader answer at once — and
 * each one would otherwise trigger a full Mithril redraw of the page. Coalesce
 * them into at most one redraw per frame-ish window.
 *
 * setTimeout rather than requestAnimationFrame on purpose: rAF does not fire in
 * a backgrounded tab, which would leave the pending flag stuck and silently
 * suppress every later redraw.
 */
const REDRAW_COALESCE_MS = 50;

let redrawPending = false;

function scheduleRedraw() {
  if (redrawPending) return;

  redrawPending = true;
  setTimeout(() => {
    redrawPending = false;
    m.redraw();
  }, REDRAW_COALESCE_MS);
}

/**
 * Holds the set of users currently reading a discussion.
 *
 * Modelled on flarum/realtime's TypingState: the socket feeds entries in via
 * {@link add}, and the view reads the live, expiry-pruned set via
 * {@link active}, which also schedules the redraw that makes a departure clear
 * itself.
 */
export default class ReadingState {
  constructor() {
    this.readers = {};
    this.timer = null;
  }

  /**
   * Record a reader.
   *
   * The timestamp is stamped locally rather than taken from the payload: the
   * sender's clock is not ours to trust, and a skewed one would either expire
   * the entry immediately or keep it alive forever.
   */
  add(data) {
    if (!data || !data.id) return;

    const previous = this.readers[data.id];
    const anon = !!data.anon;

    this.readers[data.id] = {
      id: data.id,
      name: anon ? null : data.name || null,
      avatarUrl: anon ? null : data.avatarUrl || null,
      anon,
      guest: !!data.guest,
      // Once ours, always ours — a keepalive echo must not demote the self flag.
      self: !!data.self || !!(previous && previous.self),
      time: Date.now(),
    };

    scheduleRedraw();
  }

  remove(id) {
    if (!this.readers[id]) return;

    delete this.readers[id];
    scheduleRedraw();
  }

  /**
   * Drop everything except ourselves. Used after a reconnect, where the roster
   * we accumulated may be arbitrarily stale — we re-announce and rebuild it
   * rather than show names that may have left while the socket was down.
   */
  reset() {
    const self = Object.keys(this.readers)
      .map((id) => this.readers[id])
      .filter((reader) => reader.self);

    this.readers = {};
    self.forEach((reader) => {
      this.readers[reader.id] = reader;
    });

    scheduleRedraw();
  }

  /**
   * The readers currently present, expired entries pruned, ourselves first and
   * anonymous readers last. Schedules a redraw for the moment the next entry
   * expires so the list clears itself without polling.
   */
  active() {
    const now = Date.now();
    let earliest = null;

    Object.keys(this.readers).forEach((id) => {
      const reader = this.readers[id];

      if (now - reader.time >= EXPIRY_MS) {
        delete this.readers[id];
        return;
      }

      if (earliest === null || reader.time < earliest) earliest = reader.time;
    });

    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    if (earliest !== null) {
      this.timer = setTimeout(() => m.redraw(), Math.max(250, earliest + EXPIRY_MS - now));
    }

    return Object.keys(this.readers)
      .map((id) => this.readers[id])
      .sort((a, b) => {
        if (a.self !== b.self) return a.self ? -1 : 1;
        if (a.anon !== b.anon) return a.anon ? 1 : -1;
        return (a.name || '').localeCompare(b.name || '');
      });
  }

  dispose() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
