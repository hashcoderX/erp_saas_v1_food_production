<?php

namespace App\Models\Platform;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One message in a website chat, from the visitor or from a member of the Ceylon ERP team. */
class ChatMessage extends Model
{
    public const VISITOR = 'visitor';
    public const ADMIN = 'admin';

    protected $connection = 'platform';

    protected $fillable = ['conversation_id', 'sender', 'platform_admin_id', 'body'];

    public function conversation(): BelongsTo
    {
        return $this->belongsTo(ChatConversation::class, 'conversation_id');
    }

    public function admin(): BelongsTo
    {
        return $this->belongsTo(PlatformAdmin::class, 'platform_admin_id');
    }
}
