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

## How it works

There is no server-side presence state and no new database table — the roster is
assembled entirely between clients over flarum/realtime's existing websocket.

Every reader rides `private-typing={discussionId}`, the channel realtime already
uses for the typing indicator. That channel is authorised server-side with
`Discussion::whereVisibleTo($actor)`, so its audience is exactly *everyone who can
see this discussion* — which is precisely the audience for a reading roster, with
Flarum's full visibility semantics (tags, private discussions, moderation state)
enforced for free.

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

Because the handshake does the filling, the keepalive only has to be a liveness
backstop and can be slow — 30s, with a 75s expiry. That matters: client events
fan out to every other reader, so a discussion with *n* readers costs O(n²)
messages per keepalive round. At 30s that is ~3 msg/s at 10 readers and ~83 msg/s
at 50 — comfortable. It becomes the limiting factor in the low hundreds of
concurrent readers *in a single discussion*, at which point the interval is the
knob to turn.

## Privacy model

**Read this before enabling it on a forum where it matters.**

The roster payload is client-originated and relayed by the websocket server
without inspection. That has a hard consequence:

> **"Who may see the roster" cannot be enforced any finer than "who may see the
> discussion."**

The `discussion.ekumanov-reading-now.view` permission gates *rendering*. It does
not stop a modified client that subscribes to the channel from receiving the
names. This is the same trust model flarum/realtime's own typing indicator uses —
it binds its handler behind a permission while the events still reach the socket.

So:

- ✅ **"Everyone who can see the thread can see who's in it."** Sound — the
  channel audience matches the intended audience exactly.
- ❌ **"Only staff may see who's reading."** Not achievable this way. That needs
  server-side presence state and a permission-checked endpoint.

Two deliberate choices follow from the same reasoning:

- **Core's `discloseOnline` preference is respected.** A user who turned it off
  has already said "don't show me as online", so they are counted but never named
  — they appear as an anonymous `?`, identified on the wire by a random per-tab
  token rather than their user id. (One such user in two tabs therefore counts
  twice. That is the safe direction to err in.)
- **Guests never participate.** They can technically pass the channel's auth, but
  JS-executing crawlers would otherwise show up as readers, and every guest on
  every discussion page would add a websocket plus an auth round-trip.

## Layout stability

The roster arrives after mount, so its container keeps a reserved height whether
or not it has content. Measured CLS is 0.000 across page load and across roster
changes. If you restyle it, keep the reserved box — on a forum where Core Web
Vitals matter, a roster that pops in is a layout shift on every discussion page.

It is hidden on phones (`@phone`), where the sidebar collapses into the title
controls row and a roster would crowd the reply button above the fold.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| Maximum avatars shown | 8 | Readers shown before the rest collapse into a "+N" badge |

## Development

```bash
cd js && npm ci && npm run build
```

A 2.0 build contains `flarum.reg.get` and no `flarum.core.compat`.

## License

MIT
