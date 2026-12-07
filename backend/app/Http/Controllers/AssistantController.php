<?php

namespace App\Http\Controllers;

use Anthropic\Core\Exceptions\APIConnectionException;
use Anthropic\Core\Exceptions\APIStatusException;
use Anthropic\Core\Exceptions\AuthenticationException;
use Anthropic\Core\Exceptions\BadRequestException;
use Anthropic\Core\Exceptions\OverloadedException;
use Anthropic\Core\Exceptions\PermissionDeniedException;
use Anthropic\Core\Exceptions\RateLimitException;
use App\Services\Assistant\ClaudeAssistant;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;

/**
 * Dashboard › Assistant. Prompts go to Claude from the server, so the API key never reaches the browser.
 * Errors are logged by type only: no prompt text, no key, no raw provider message reaches the log or the user.
 */
class AssistantController extends Controller
{
    public function query(Request $request, ClaudeAssistant $assistant): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'prompt' => 'required|string|max:5000',
            'mode' => 'nullable|in:' . implode(',', ClaudeAssistant::MODES),
            // The chat so far (oldest first). Only text is accepted; the server trims it to the latest turns.
            'history' => 'nullable|array|max:40',
            'history.*.role' => 'required|in:user,assistant',
            'history.*.content' => 'required|string|max:20000',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $validator->errors(),
            ], 422);
        }

        if (!$assistant->configured()) {
            return $this->fail('The assistant is switched off. Ask the administrator to set ANTHROPIC_API_KEY in the backend .env.', 503);
        }

        $payload = $validator->validated();
        $prompt = trim((string) $payload['prompt']);
        $mode = (string) ($payload['mode'] ?? 'help');

        try {
            $answer = $assistant->ask($prompt, $mode, array_values($payload['history'] ?? []), $request->user());
        } catch (RateLimitException|OverloadedException $e) {
            $this->logFailure($e, $mode, $request);

            return $this->fail('The assistant is busy right now. Try again in a minute.', 503);
        } catch (AuthenticationException|PermissionDeniedException $e) {
            $this->logFailure($e, $mode, $request);

            return $this->fail('The assistant is not set up correctly. Ask the administrator to check the Claude API key.', 503);
        } catch (BadRequestException $e) {
            $this->logFailure($e, $mode, $request);

            return $this->fail('The assistant could not take that request. Try rewording it or making it shorter.', 422);
        } catch (APIConnectionException $e) {
            $this->logFailure($e, $mode, $request);

            return $this->fail('The assistant could not be reached. Check the server\'s internet connection and try again.', 504);
        } catch (APIStatusException $e) {
            $this->logFailure($e, $mode, $request);

            return $this->fail('The assistant service is unavailable. Try again shortly.', 502);
        } catch (\Throwable $e) {
            $this->logFailure($e, $mode, $request);

            return $this->fail('The assistant service is unavailable. Try again shortly.', 500);
        }

        if ($answer['stop_reason'] === 'refusal') {
            return $this->fail('The assistant can\'t help with that request.', 422);
        }

        $note = $answer['stop_reason'] === 'max_tokens' ? 'The answer was cut short. Ask for a shorter or more specific answer.' : null;
        unset($answer['stop_reason']);

        return response()->json([
            'success' => true,
            'data' => $answer,
            'note' => $note,
        ]);
    }

    private function fail(string $message, int $status): JsonResponse
    {
        return response()->json(['success' => false, 'message' => $message], $status);
    }

    private function logFailure(\Throwable $e, string $mode, Request $request): void
    {
        Log::warning('Assistant query failed', [
            'exception' => $e::class,
            'status' => $e instanceof APIStatusException ? $e->status : null,
            'mode' => $mode,
            'user_id' => $request->user()?->id,
        ]);
    }
}
