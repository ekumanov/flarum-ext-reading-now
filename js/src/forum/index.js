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
    this.readingState = startSession(discussion.id());
  });

  extend('flarum/forum/components/DiscussionPage', 'onremove', function () {
    stopSession();
    this.readingState = null;
  });

  extend('flarum/forum/components/DiscussionPage', 'sidebarItems', function (items) {
    if (!this.discussion || !this.readingState) return;
    if (!this.discussion.attribute('canViewWhoReads')) return;

    // Below the scrubber (-100), so it never displaces the discussion controls.
    items.add('readingNow', m(ReadingNow, { state: this.readingState }), -110);
  });
});
