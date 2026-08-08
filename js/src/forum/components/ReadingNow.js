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
 * Accessibility: the avatar strip is decorative and is hidden from assistive
 * technology, because announcing eight separate avatar labels is noise. A single
 * sr-only sentence carries the same information in a readable form ("3 reading
 * now: alice, bob, and 1 who hid their online status"). It is deliberately NOT
 * an aria-live region — the roster changes on its own every time somebody opens
 * or leaves the page, and announcing that would talk over whatever the user is
 * actually doing.
 *
 * Layout: the outer element keeps a reserved height whether or not it has
 * content, and the avatar strip never wraps, so the roster appearing or growing
 * after mount cannot shift the page. See README "Layout stability".
 */
export default class ReadingNow extends Component {
  view() {
    const state = this.attrs.state;

    if (!state) return null;

    const readers = state.active();

    // Guests are shown as a single aggregate count rather than a row of
    // identical anonymous avatars — twelve indistinguishable "?" circles convey
    // nothing that "12 guests" doesn't say better, and in far less space.
    const members = readers.filter((reader) => !reader.guest);
    const guests = readers.length - members.length;

    const max = app.forum.attribute('ekumanov-reading-now.max-avatars') || 6;
    const shown = members.slice(0, max);
    const overflow = members.length - shown.length;

    return m(
      '.ReadingNow',
      { role: 'group', 'aria-label': text('ekumanov-reading-now.forum.group_label') },
      [
        m('.ReadingNow-label', { 'aria-hidden': 'true' }, app.translator.trans('ekumanov-reading-now.forum.reading_now', { count: readers.length })),
        m('span.sr-only', this.summary(members, guests)),
        m('.ReadingNow-avatars', { 'aria-hidden': 'true' }, [
          // Keyed by reader id so a departure in the middle of the list doesn't
          // make every following avatar reload its image. Mithril requires a
          // fragment's children to be uniformly keyed, which is why the overflow
          // badge below is a sibling of this strip rather than one of its
          // children — mixing them throws and, worse, leaves the DOM unpatched
          // so the roster silently freezes at whatever it last rendered.
          m('.ReadingNow-strip', shown.map((reader) => this.avatar(reader))),
          overflow > 0 ? m('span.ReadingNow-overflow', '+' + overflow) : null,
          guests > 0
            ? m('span.ReadingNow-guests', { title: text('ekumanov-reading-now.forum.guests', { count: guests }) }, [
                m('i.fas.fa-user', { 'aria-hidden': 'true' }),
                m('span', guests),
              ])
            : null,
        ]),
      ]
    );
  }

  /**
   * The whole roster as one sentence, for screen readers.
   *
   * This is the only accessible representation — the avatar row is aria-hidden,
   * because eight separate avatar labels is noise rather than information.
   */
  summary(members, guests) {
    const total = members.length + guests;

    if (!total) return text('ekumanov-reading-now.forum.sr_nobody');

    const named = members.filter((r) => !r.anon).map((r) => r.name || '?');
    const hidden = members.length - named.length;

    const parts = named.slice();

    if (hidden > 0) parts.push(text('ekumanov-reading-now.forum.sr_hidden_count', { count: hidden }));
    if (guests > 0) parts.push(text('ekumanov-reading-now.forum.guests', { count: guests }));

    return text('ekumanov-reading-now.forum.sr_summary', { count: total, readers: parts.join(', ') });
  }

  avatar(reader) {
    if (reader.anon) {
      const label = text('ekumanov-reading-now.forum.anonymous_reader');

      return m('span.Avatar.ReadingNow-avatar.ReadingNow-avatar--anonymous', { title: label, key: reader.id }, '?');
    }

    const name = reader.name || '?';
    const title = reader.self ? text('ekumanov-reading-now.forum.you', { name }) : name;

    if (reader.avatarUrl) {
      return m('img.Avatar.ReadingNow-avatar', {
        src: reader.avatarUrl,
        alt: '',
        title,
        loading: 'lazy',
        key: reader.id,
      });
    }

    return m(
      'span.Avatar.ReadingNow-avatar',
      {
        title,
        key: reader.id,
        style: { '--avatar-bg': '#' + stringToColor(name) },
      },
      name.charAt(0).toUpperCase()
    );
  }
}
