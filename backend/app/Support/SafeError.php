<?php

namespace App\Support;

use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * W-15: what to show the user when something fails. Business-rule messages (RuntimeException and
 * friends, thrown on purpose with a plain-language message) are shown as they are. Database, file and
 * system errors are logged in full and the user gets a short message with a reference number that
 * support can find in the log. With APP_DEBUG on (development), the real message is shown.
 */
class SafeError
{
    public static function message(Throwable $e, string $fallback = 'Something went wrong.'): string
    {
        if (config('app.debug')) {
            return $e->getMessage();
        }

        $isBusiness = ($e instanceof \RuntimeException || $e instanceof \DomainException || $e instanceof \InvalidArgumentException)
            && !$e instanceof \PDOException
            && !$e instanceof \Illuminate\Database\QueryException
            && !$e instanceof \ErrorException
            && !$e instanceof \Symfony\Component\HttpKernel\Exception\HttpException;

        if ($isBusiness && $e->getMessage() !== '') {
            return $e->getMessage();
        }

        // A rule enforced by the database (SQLSTATE 45000) carries a plain message meant for the user.
        if ($e instanceof \Illuminate\Database\QueryException && ($e->errorInfo[0] ?? null) === '45000' && !empty($e->errorInfo[2])) {
            return (string) $e->errorInfo[2];
        }

        $ref = strtoupper(Str::random(8));
        Log::error("Error {$ref}: " . $e->getMessage(), ['exception' => $e::class, 'file' => $e->getFile() . ':' . $e->getLine()]);

        return rtrim($fallback, '. ') . ". Reference {$ref}. If it happens again, give this reference to your administrator.";
    }
}
