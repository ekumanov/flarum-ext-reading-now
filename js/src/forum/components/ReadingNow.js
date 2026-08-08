import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import stringToColor from 'flarum/common/utils/stringToColor';
import extractText from 'flarum/common/utils/extractText';

/**
 * Translations go through extractText before being used as `title`/`aria-label`.
 * The translator returns an array of parts for interpolated strings, which the
 * DOM stringifies with commas — "alice, (you)" instead of "alice (you)".
 */
function text(key, params) {
  return extractText(app.translator.trans(key, params));
}

/**
 * The reading roster.
 *
 * Readers are rendered straight from the payload rather than from User models:
 * a lurker who has never posted in the discussion is not in the store, and
 * fetching them would mean an API round-trip per reader. So this replicates
 * core Avatar's markup (`.Avatar`, image or coloured initial) by hand.
 *
 * The outer element keeps a reserved height whether or not it has content, so
 * the roster appearing after mount never shifts the page. Layout stability on
 * discussion pages is load-bearing here — see README "Layout stability".
 */
export default class ReadingNow extends Component {
  view() {
    const state = this.attrs.state;

    if (!state) return null;

    const readers = state.active();
    const max = app.forum.attribute('ekumanov-reading-now.max-avatars') || 8;
    const shown = readers.slice(0, max);
    const overflow = readers.length - shown.length;

    return m('.ReadingNow', [
      m('.ReadingNow-label', app.translator.trans('ekumanov-reading-now.forum.reading_now', { count: readers.length })),
      m(
        '.ReadingNow-avatars',
        readers.length
          ? [].concat(
              shown.map((reader) => this.avatar(reader)),
              // The avatars are keyed (by reader id, so a departure in the
              // middle of the list doesn't make every following avatar reload
              // its image). Mithril requires a fragment's children to be
              // uniformly keyed or uniformly unkeyed, so this badge needs a key
              // too — without one it throws and, worse, leaves the DOM
              // unpatched, so the roster silently freezes at whatever it last
              // rendered. Only reproduces once there are more readers than
              // max-avatars, which is why it hides from casual testing.
              overflow > 0
                ? m('span.ReadingNow-overflow', { title: overflowTitle(overflow), key: '__overflow' }, '+' + overflow)
                : []
            )
          : null
      ),
    ]);
  }

  avatar(reader) {
    if (reader.anon) {
      const label = text('ekumanov-reading-now.forum.anonymous_reader');

      return m(
        'span.Avatar.ReadingNow-avatar.ReadingNow-avatar--anonymous',
        { role: 'img', 'aria-label': label, title: label, key: reader.id },
        '?'
      );
    }

    const name = reader.name || '?';
    const title = reader.self ? text('ekumanov-reading-now.forum.you', { name }) : name;

    if (reader.avatarUrl) {
      return m('img.Avatar.ReadingNow-avatar', {
        src: reader.avatarUrl,
        alt: name,
        title,
        loading: 'lazy',
        key: reader.id,
      });
    }

    return m(
      'span.Avatar.ReadingNow-avatar',
      {
        role: 'img',
        'aria-label': name,
        title,
        key: reader.id,
        style: { '--avatar-bg': '#' + stringToColor(name) },
      },
      name.charAt(0).toUpperCase()
    );
  }
}

function overflowTitle(count) {
  return text('ekumanov-reading-now.forum.and_more', { count });
}
