import app from 'flarum/admin/app';
import Extend from 'flarum/common/extenders';

export default [
  new Extend.Admin()
    .permission(
      () => ({
        icon: 'fas fa-book-open',
        label: app.translator.trans('ekumanov-reading-now.admin.permission.view'),
        permission: 'discussion.ekumanov-reading-now.view',
        // Guests may be granted this (they observe without ever appearing in
        // the roster themselves), but are NOT granted it by default — see the
        // README, it costs a websocket plus an auth round-trip per guest.
        allowGuest: true,
      }),
      'view'
    )
    .setting(() => ({
      setting: 'ekumanov-reading-now.count-guests',
      label: app.translator.trans('ekumanov-reading-now.admin.settings.count-guests'),
      help: app.translator.trans('ekumanov-reading-now.admin.settings.count-guests-help'),
      type: 'boolean',
    }))
    .setting(() => ({
      setting: 'ekumanov-reading-now.max-avatars',
      label: app.translator.trans('ekumanov-reading-now.admin.settings.max-avatars'),
      help: app.translator.trans('ekumanov-reading-now.admin.settings.max-avatars-help'),
      type: 'number',
      min: 1,
      max: 50,
    })),
];
