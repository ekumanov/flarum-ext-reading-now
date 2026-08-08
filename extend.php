<?php

/*
 * This file is part of ekumanov/flarum-ext-reading-now.
 *
 * For detailed copyright and license information, please view the
 * LICENSE file that was distributed with this source code.
 */

use Flarum\Api\Context;
use Flarum\Api\Resource;
use Flarum\Api\Schema;
use Flarum\Discussion\Discussion;
use Flarum\Extend;

return [
    (new Extend\Frontend('forum'))
        ->js(__DIR__.'/js/dist/forum.js')
        ->css(__DIR__.'/resources/less/forum.less'),

    (new Extend\Frontend('admin'))
        ->js(__DIR__.'/js/dist/admin.js'),

    new Extend\Locales(__DIR__.'/resources/locale'),

    // Whether the actor may see the roster for this discussion.
    //
    // Mirrors the shape of flarum/realtime's own `canViewWhoTypes`. Note this
    // gates *rendering* only: the roster payload is a client-originated event
    // relayed to every connection on the discussion's channel, so it cannot be
    // withheld from a modified client below channel granularity. See README
    // "Privacy model" — this is the same trust model realtime's typing
    // indicator uses.
    (new Extend\ApiResource(Resource\DiscussionResource::class))
        ->fields(fn () => [
            Schema\Boolean::make('canViewWhoReads')
                ->get(fn (Discussion $model, Context $context) => $context->getActor()->can('ekumanov-reading-now.view', $model)),
        ]),

    (new Extend\Settings())
        ->default('ekumanov-reading-now.max-avatars', 6)
        // Off by default: guests are usually the largest population on a public
        // discussion, so counting them scales the client-event fan-out with
        // guest volume rather than member volume. See README "Scale".
        ->default('ekumanov-reading-now.count-guests', false)
        ->serializeToForum('ekumanov-reading-now.max-avatars', 'ekumanov-reading-now.max-avatars', 'intval')
        ->serializeToForum('ekumanov-reading-now.count-guests', 'ekumanov-reading-now.count-guests', 'boolval'),
];
