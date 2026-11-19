<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\RateLimiter;
use Laravel\Fortify\Features;
use Tests\TestCase;

class PasswordResetEnumerationTest extends TestCase
{
    use RefreshDatabase;

    private const GENERIC_STATUS = 'If that email address exists, a reset link has been sent.';

    private const EXISTING_EMAIL = 'existing@example.com';

    private const UNKNOWN_EMAIL = 'unknown@example.com';

    private const IP = '127.0.0.1';

    protected function setUp(): void
    {
        parent::setUp();

        $this->skipUnlessFortifyHas(Features::resetPasswords());

        Notification::fake();

        RateLimiter::clear($this->resetLimiterKey(self::EXISTING_EMAIL));
        RateLimiter::clear($this->resetLimiterKey(self::UNKNOWN_EMAIL));
    }

    public function test_unknown_and_existing_emails_receive_the_same_generic_status_message(): void
    {
        User::factory()->create(['email' => self::EXISTING_EMAIL]);

        $unknownResponse = $this->post(route('password.email'), ['email' => self::UNKNOWN_EMAIL]);
        $existingResponse = $this->post(route('password.email'), ['email' => self::EXISTING_EMAIL]);

        $unknownResponse->assertSessionHas('status', self::GENERIC_STATUS);
        $existingResponse->assertSessionHas('status', self::GENERIC_STATUS);
    }

    public function test_unknown_email_does_not_receive_a_reset_notification(): void
    {
        $this->post(route('password.email'), ['email' => self::UNKNOWN_EMAIL]);

        Notification::assertNothingSent();
    }

    public function test_existing_email_receives_a_reset_notification(): void
    {
        $user = User::factory()->create(['email' => self::EXISTING_EMAIL]);

        $this->post(route('password.email'), ['email' => self::EXISTING_EMAIL]);

        Notification::assertSentTo($user, ResetPassword::class);
    }

    public function test_a_second_request_inside_the_throttle_window_stays_generic(): void
    {
        User::factory()->create(['email' => self::EXISTING_EMAIL]);

        $this->post(route('password.email'), ['email' => self::EXISTING_EMAIL]);

        $secondResponse = $this->post(route('password.email'), ['email' => self::EXISTING_EMAIL]);

        $secondResponse->assertStatus(302);
        $secondResponse->assertSessionHas('status', self::GENERIC_STATUS);
        $this->assertNotSame('Too many attempts. Please try again later.', session('status'));
    }

    public function test_a_malformed_email_is_rejected(): void
    {
        $response = $this->post(route('password.email'), ['email' => 'not-an-email']);

        $response->assertSessionHasErrors('email');
        $response->assertSessionMissing('status');
        Notification::assertNothingSent();
    }

    private function resetLimiterKey(string $email): string
    {
        return 'throttle-sensitive:password-email:'.strtolower($email).'|'.self::IP;
    }
}
