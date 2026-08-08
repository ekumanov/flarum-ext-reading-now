<?php

/*
 * This file is part of ekumanov/flarum-ext-reading-now.
 *
 * For detailed copyright and license information, please view the
 * LICENSE file that was distributed with this source code.
 */

use Flarum\Database\Migration;
use Flarum\Group\Group;

// Members can see the roster by default. Guests are deliberately not granted
// it: guests never broadcast their presence (the client only participates when
// logged in), so granting them the view permission would only ever show them
// an empty list.
return Migration::addPermissions([
    'discussion.ekumanov-reading-now.view' => Group::MEMBER_ID,
]);
