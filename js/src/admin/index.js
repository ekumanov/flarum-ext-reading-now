import app from 'flarum/admin/app';
import Extend from 'flarum/common/extenders';

export default [
  new Extend.Admin()
    .permission(
      () => ({
        icon: 'fas fa-book-open',
        label: app.translator.trans('ekumanov-reading-now.admin.permission.view'),
        permission: 'discussion.ekumanov-reading-now.view',
      }),
      'view'
    )
    .setting(() => ({
      setting: 'ekumanov-reading-now.max-avatars',
      label: app.translator.trans('ekumanov-reading-now.admin.settings.max-avatars'),
      help: app.translator.trans('ekumanov-reading-now.admin.settings.max-avatars-help'),
      type: 'number',
      min: 1,
      max: 50,
    })),
];
