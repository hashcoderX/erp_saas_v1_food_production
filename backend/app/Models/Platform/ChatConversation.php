<?php

namespace App\Models\Platform;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A website visitor's chat with the Ceylon ERP team. */
class ChatConversation extends Model
{
    public const OPEN = 'open';
    public const CLOSED = 'closed';

    /** The visitor counts as "on the website" if their browser checked in this recently (seconds). */
    public const ONLINE_SECONDS = 45;

    protected $connection = 'platform';

    protected $fillable = ['token_hash', 'name', 'email', 'status', 'admin_unread', 'visitor_unread', 'last_message_at', 'visitor_seen_at', 'page', 'ip', 'user_agent'];

    protected $hidden = ['token_hash'];

    protected function casts(): array
    {
        return [
            'admin_unread' => 'integer',
            'visitor_unread' => 'integer',
            'last_message_at' => 'datetime',
            'visitor_seen_at' => 'datetime',
        ];
    }

    public function messages(): HasMany
    {
        return $this->hasMany(ChatMessage::class, 'conversation_id');
    }

    public static function hashToken(string $token): string
    {
        return hash('sha256', $token);
    }

    public static function findByToken(?string $token): ?self
    {
        return $token && strlen($token) <= 100 ? static::where('token_hash', static::hashToken($token))->first() : null;
    }

    public function visitorOnline(): bool
    {
        return $this->visitor_seen_at !== null && $this->visitor_seen_at->gt(now()->subSeconds(self::ONLINE_SECONDS));
    }
}
