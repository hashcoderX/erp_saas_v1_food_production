<?php

namespace App\Services\Chat;

use App\Models\Platform\ChatConversation;
use App\Models\Platform\ChatMessage;
use App\Models\Platform\PlatformAdmin;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

/** Website chat helpers: how a message is shown, and the emails. A failed email never stops the chat itself. */
class WebsiteChat
{
    public const MAX_LENGTH = 2000;

    /** A message as the website or the admin panel shows it. Visitors see only the team member's first name. */
    public static function message(ChatMessage $m, bool $forAdmin = false): array
    {
        $admin = $m->sender === ChatMessage::ADMIN ? $m->admin : null;

        return [
            'id' => $m->id,
            'from' => $m->sender === ChatMessage::ADMIN ? 'team' : 'visitor',
            'name' => $m->sender === ChatMessage::ADMIN
                ? ($forAdmin ? ($admin?->name ?? 'Team') : (Str::before(trim($admin?->name ?? ''), ' ') ?: 'Ceylon ERP team'))
                : $m->conversation?->name,
            'body' => $m->body,
            'at' => $m->created_at?->toIso8601String(),
        ];
    }

    /** Tell the team a new chat has started. */
    public static function notifyTeam(ChatConversation $c, string $firstMessage): void
    {
        $link = config('billing.website_url') . '/admin/chats?id=' . $c->id;
        $body = implode("\n", [
            "{$c->name} <{$c->email}> started a chat on the website" . ($c->page ? " ({$c->page})" : '') . ':',
            '',
            Str::limit($firstMessage, 1000),
            '',
            "Reply in the admin panel: $link",
        ]);

        foreach (PlatformAdmin::where('is_active', true)->pluck('email') as $email) {
            self::send($email, null, "New website chat from {$c->name}", $body, ['conversation' => $c->id]);
        }
    }

    /** The visitor has left the website: send the team's reply by email so it is not missed. */
    public static function emailReply(ChatConversation $c, ChatMessage $reply): void
    {
        $from = self::message($reply)['name'];
        $body = implode("\n", [
            "Hello {$c->name},",
            '',
            "$from from Ceylon ERP replied to your chat:",
            '',
            $reply->body,
            '',
            'To continue the conversation, open ' . config('billing.website_url') . ' in the same browser and click the chat button, or just reply to this email.',
            '',
            'Ceylon ERP · 070 293 2000',
        ]);

        self::send($c->email, $c->name, 'Reply to your chat with Ceylon ERP', $body, ['conversation' => $c->id]);
    }

    private static function send(string $to, ?string $name, string $subject, string $body, array $context): void
    {
        try {
            Mail::raw($body, fn ($m) => $m->to($to, $name)->subject($subject));
        } catch (\Throwable $e) {
            Log::warning('Website chat email not sent', $context + ['error' => $e->getMessage()]);
        }
    }
}
