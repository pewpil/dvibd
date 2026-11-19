<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\RateLimiter;
use Laravel\Fortify\Features;
use Tests\TestCase;

class AuthThrottlingTest extends TestCase
{
    use RefreshDatabase;

    private const EXISTING_EMAIL = 'existing@example.com';

    private const UNKNOWN_EMAIL = 'unknown@example.com';

    private const IP = '127.0.0.1';

    protected function setUp(): void
    {
        parent::setUp();

        RateLimiter::clear('throttle-sensitive:register:'.self::IP);
        RateLimiter::clear($this->resetLimiterKey(self::EXISTING_EMAIL));
        RateLimiter::clear($this->resetLimiterKey(self::UNKNOWN_EMAIL));
        RateLimiter::clear('throttle-sensitive:password-confirm:'.self::IP);
    }

    public function test_registration_attempts_are_throttled_per_ip(): void
    {
        $this->skipUnlessFortifyHas(Features::registration());

        for ($attempt = 1; $attempt <= 5; $attempt++) {
            $this->post(route('register.store'))
                ->assertStatus(302)
                ->assertSessionHasErrors();
        }

        $this->post(route('register.store'))->assertStatus(429);
    }

    public function test_password_confirmation_attempts_are_throttled_per_user(): void
    {
        $user = User::factory()->create();

        RateLimiter::clear('throttle-sensitive:password-confirm:'.$user->id);

        for ($attempt = 1; $attempt <= 5; $attempt++) {
            $this->actingAs($user)
                ->from('/settings/security')
                ->post(route('password.confirm.store'), ['password' => 'wrong-password'])
                ->assertStatus(302);
        }

        $this->actingAs($user)
            ->from('/settings/security')
            ->post(route('password.confirm.store'), ['password' => 'wrong-password'])
            ->assertStatus(429);
    }

    public function test_password_reset_requests_are_throttled_per_email(): void
    {
        $this->skipUnlessFortifyHas(Features::resetPasswords());

        User::factory()->create(['email' => self::EXISTING_EMAIL]);

        $this->throttlePasswordReset(self::EXISTING_EMAIL);

        $this->post(route('password.email'), ['email' => self::EXISTING_EMAIL])
            ->assertStatus(429);
    }

    public function test_throttled_password_reset_response_does_not_reveal_whether_the_email_exists(): void
    {
        $this->skipUnlessFortifyHas(Features::resetPasswords());

        $user = User::factory()->create(['email' => self::EXISTING_EMAIL]);

        $this->throttlePasswordReset(self::EXISTING_EMAIL);
        $existingResponse = $this->post(route('password.email'), ['email' => self::EXISTING_EMAIL]);

        $this->throttlePasswordReset(self::UNKNOWN_EMAIL);
        $unknownResponse = $this->post(route('password.email'), ['email' => self::UNKNOWN_EMAIL]);

        $existingResponse->assertStatus(429);
        $unknownResponse->assertStatus(429);

        $existingBody = (string) $existingResponse->getContent();
        $unknownBody = (string) $unknownResponse->getContent();

        $this->assertSame($existingBody, $unknownBody);
        $this->assertStringNotContainsString($user->email, $existingBody);
        $this->assertStringNotContainsString(self::UNKNOWN_EMAIL, $unknownBody);
    }

    private function throttlePasswordReset(string $email): void
    {
        for ($attempt = 1; $attempt <= 5; $attempt++) {
            $this->post(route('password.email'), ['email' => $email])
                ->assertStatus(302);
        }
    }

    private function resetLimiterKey(string $email): string
    {
        return 'throttle-sensitive:password-email:'.strtolower($email).'|'.self::IP;
    }
}
