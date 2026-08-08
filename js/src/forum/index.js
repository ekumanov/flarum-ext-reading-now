import app from 'flarum/forum/app';
import { extend } from 'flarum/common/extend';
import ReadingNow from './components/ReadingNow';
import { startSession, stopSession } from './session';

export { default as ReadingState } from './states/ReadingState';
export { default as ReadingNow } from './components/ReadingNow';

app.initializers.add('ekumanov-reading-now', () => {
  // DiscussionPage is lazy-loaded, so it is extended by module path rather than
  // by importing it: a top-level import compiles to a `flarum.reg.get(...)`
  // that evaluates before the module is registered, yielding undefined.
  // flarum/realtime extends PostStream the same way.

  // `show` carries the discussion as an argument, which matters because it only
  // assigns `this.discussion` inside a promise callback — it is not yet set
  // when this runs.
  extend('flarum/forum/components/DiscussionPage', 'show', function (result, discussion) {
    // The permission decides whether we subscribe at all, so a guest who may not
    // see the roster costs nothing — no websocket auth round-trip, no channel.
    // A logged-in member without it still transmits (they ARE present), they
    // just don't get to look.
    this.readingState = startSession(discussion.id(), !!discussion.attribute('canViewWhoReads'));
  });

  extend('flarum/forum/components/DiscussionPage', 'onremove', function () {
    stopSession();
    this.readingState = null;
  });

  extend('flarum/forum/components/DiscussionPage', 'sidebarItems', function (items) {
    if (!this.discussion || !this.readingState) return;
    if (!this.discussion.attribute('canViewWhoReads')) return;

    // Above the scrubber (-100) rather than below it. Two reasons: the roster is
    // more useful near the top of the sidebar than buried under a tall scrubber,
    // and the last sidebar item sits lowest in the viewport, which is exactly
    // where full-width `position: fixed; bottom: 0` strips live — post-search's
    // in-discussion search toolbar and inline-audio's player bar both do this,
    // and they were overlaying the roster when it was last.
    items.add('readingNow', m(ReadingNow, { state: this.readingState }), -90);
  });
});
