<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class ThrottleSensitiveAuth
{
    /**
     * Handle an incoming request.
     *
     * @param  Closure(Request): (Response)  $next
     */
    public function handle(Request $request, Closure $next): Response
    {
        $limiter = $this->limiterFor($request);

        if ($limiter === null) {
            return $next($request);
        }

        if (RateLimiter::tooManyAttempts($limiter['key'], $limiter['maxAttempts'])) {
            $retryAfter = (string) RateLimiter::availableIn($limiter['key']);
            $message = __('Too many attempts. Please try again later.');

            return $request->expectsJson()
                ? response()->json(['message' => $message], 429, ['Retry-After' => $retryAfter])
                : response($message, 429, ['Retry-After' => $retryAfter]);
        }

        RateLimiter::hit($limiter['key'], 60);

        return $next($request);
    }

    /**
     * Get the rate limit that applies to the request.
     *
     * @return array{key: string, maxAttempts: int}|null
     */
    private function limiterFor(Request $request): ?array
    {
        return match ($request->route()?->getName()) {
            'password.email' => [
                'key' => 'throttle-sensitive:password-email:'.Str::lower((string) $request->input('email')).'|'.$request->ip(),
                'maxAttempts' => 5,
            ],
            'password.confirm.store' => [
                'key' => 'throttle-sensitive:password-confirm:'.(string) ($request->user()?->getAuthIdentifier() ?? $request->ip()),
                'maxAttempts' => 5,
            ],
            'register.store' => [
                'key' => 'throttle-sensitive:register:'.$request->ip(),
                'maxAttempts' => 5,
            ],
            default => null,
        };
    }
}
