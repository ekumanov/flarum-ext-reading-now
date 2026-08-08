# Reading Now

[![MIT license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A [Flarum](https://flarum.org) 2.0 extension that shows which users are currently
reading a discussion, live, as a small avatar roster in the discussion sidebar.

Requires [flarum/realtime](https://github.com/flarum/realtime) — the roster rides
on its websocket. Without it the extension does nothing.

## Install

```bash
composer require ekumanov/flarum-ext-reading-now
```

Then enable it in the admin panel and grant the **See who is reading a discussion**
permission (Members have it by default).

## What people see

| Who | Sees |
|---|---|
| Member with the permission | Names and avatars of readers who disclose their online status, plus a count of those who don't |
| Member without it | Nothing — but they still appear in other people's rosters, because they are present |
| Guest | Nothing by default. Admins may grant guests the permission; they then observe without ever appearing |
| Anyone, about a hidden user | A `?` avatar and a count. Never a name — **not even admins or moderators**, see below |

## How it works

There is no server-side presence state and no new database table — the roster is
assembled entirely between clients over flarum/realtime's existing websocket.

Every reader rides `private-typing={discussionId}`, the channel realtime already
uses for the typing indicator. That channel is authorised server-side with
`Discussion::whereVisibleTo($actor)`, so its audience is exactly *everyone who can
see this discussion* — which is precisely the audience for a reading roster, with
Flarum's full visibility semantics (tags, private/hidden discussions, moderation
state) enforced for free. A user who cannot see a discussion is refused the
channel with a 403.

Three client events do the work:

| Event | When |
|---|---|
| `client-reading-hello` | on entering the discussion — "who else is here?" |
| `client-reading` | in reply to a hello, plus a slow keepalive |
| `client-reading-bye` | on leaving |

The **hello handshake** is what fills a newcomer's roster. Pusher presence
channels would normally hand you the member list on subscribe, but Flarum 2.0's
realtime cannot expose per-discussion presence channels (its auth controller
matches `^presence-([a-z-]+)$` — no digits, no ids — and resolves the subject via
`method_exists` on the controller itself, so extensions cannot add one). So a
newcomer asks, and everyone already present answers.

### When someone stops counting as "reading"

- **Navigates away or closes the tab** — removed immediately, via `client-reading-bye`
  (on `pagehide`, which also covers bfcache suspend).
- **Switches to another tab or minimises** — stops transmitting at once, and decays
  out of everyone's roster when the 75s expiry elapses. No bye is sent for this,
  deliberately: a quick tab switch would otherwise churn the channel with
  leave/rejoin traffic. So an idle background tab does *not* keep someone listed.
- **Crashes, loses network, closes the laptop** — the 75s expiry is the backstop.

## Privacy model

**Read this before enabling it on a forum where it matters.**

The roster payload is client-originated and relayed by the websocket server
without inspection. That has a hard consequence:

> **"Who may see the roster" cannot be enforced any finer than "who may see the
> discussion."**

The `discussion.ekumanov-reading-now.view` permission gates *rendering*. It does
not stop a modified client that subscribes to the channel from receiving the
names. Two concrete consequences, both verified against a running forum:

- **On a public discussion, this includes logged-out guests.** flarum/realtime
  subscribes *every* visitor to `private-typing={id}` unconditionally (it does so
  for the typing indicator, in `PostStream`'s view), so a guest's socket already
  receives the roster events whether or not this extension is installed on their
  side. They render nothing, but the data reaches the browser. Treat the roster of
  a publicly visible discussion as public information.
- **Admins and moderators cannot unmask a hidden reader.** Core lets privileged
  users see `lastSeenAt` even for users who set `discloseOnline: false`; this
  extension cannot offer the equivalent. Revealing the name to a moderator would
  mean putting it on a channel everyone else is listening to. Anonymity here is
  therefore absolute, which matches flarum/realtime's own typing indicator.

So:

- ✅ **"Everyone who can see the thread can see who's in it."** Sound — the
  channel audience matches the intended audience exactly.
- ❌ **"Only staff may see who's reading."** Not achievable this way. That needs
  server-side presence state and a permission-checked endpoint.

### `discloseOnline` is respected

`discloseOnline` is a core preference. A user who turned it off has already said
"don't show me as online", so they are counted but never named — they appear as an
anonymous `?`, identified on the wire by a random per-tab token rather than their
user id. (One such user in two tabs therefore counts twice. That is the safe
direction to err in.)

## Guests

Off by default, on two axes:

- **Seeing the roster** — guests are not granted the view permission by default.
  An admin can grant it; guests then observe and never appear.
- **Being counted** — the **Count guests** setting (default off) lets logged-out
  visitors announce themselves, so members see e.g. "12 reading now" with a
  "6 guests" chip. Guests are aggregated into a single count, never named and
  never given an identity beyond a random per-session token.

Guest counting is off by default because guests are usually the largest population
on a public discussion, so it scales the client-event traffic with guest volume
rather than member volume. Two guards keep it bounded when enabled:

- Automated user agents are excluded client-side, using the same needle list as
  the server-side gate in `ekumanov/flarum-ext-forum-widgets` (JS-executing
  crawlers otherwise inflate the count). This is a noise filter, not a security
  control.
- Guests answer hellos at most once every 15s, spread over a 4s jitter window, so
  a stream of arrivals cannot make every guest transmit on each one.

## Scale

Client events fan out to every other subscriber, so a discussion with *n* readers
costs O(n²) messages per keepalive round. At the 30s keepalive that is roughly
3 msg/s at 10 readers and 83 msg/s at 50 — comfortable. It becomes the limiting
factor in the low hundreds of concurrent readers *in a single discussion*, at
which point the keepalive interval is the knob to turn. Note `realtime:serve` is a
single process, so that budget is shared across the whole forum.

The extension adds **no** extra websocket or auth round-trip when realtime's typing
indicator is enabled — it reuses that subscription. A client that can neither
appear in the roster nor see it (a guest, by default) does not subscribe at all.
Incoming signals are coalesced into at most one Mithril redraw per 50ms, so a
burst of hello replies does not cause a redraw storm.

## Layout, placement and accessibility

The roster renders in the discussion sidebar, **above the scrubber**. It is placed
there rather than last on purpose: the final sidebar item sits lowest in the
viewport, which is exactly where full-width `position: fixed; bottom: 0` strips
live — both `ekumanov/flarum-ext-post-search`'s in-discussion search toolbar and
`ekumanov/flarum-ext-inline-audio`'s player bar are such strips, and they overlaid
the roster when it was last.

The container keeps a reserved height whether or not it has content, and the
avatar strip is a single non-wrapping overlapping stack. Measured CLS is **0.000**
across page load, roster growth, and a 21-reader roster. If you restyle it, keep
the reserved box and the non-wrapping row — a roster that wraps to a second row or
pops in is a layout shift on every discussion page.

It is hidden on phones (`@phone`), where the sidebar collapses into the title
controls row.

For screen readers, the avatar strip is `aria-hidden` and the whole roster is
carried by one sentence — "5 people reading now: alice, bob, 3 guests" — because
announcing six separate avatar labels is noise rather than information. It is
deliberately **not** an `aria-live` region: the roster changes whenever anyone
opens or leaves the page, and announcing that would talk over whatever the user is
doing.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| Maximum avatars shown | 6 | Readers shown before the rest collapse into a "+N" badge. Six is chosen to fit Flarum's ~180px sidebar alongside the badge and the guest chip |
| Count guests | off | Show logged-out visitors as an aggregate count — see "Guests" above |

## Development

```bash
cd js && npm ci && npm run build
```

A 2.0 build contains `flarum.reg.get` and no `flarum.core.compat`.

## License

MIT
