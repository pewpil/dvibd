<?php

namespace App\Actions;

use Illuminate\Support\Facades\DB;

class InvalidateOtherSessions
{
    public function __invoke(string $userId, ?string $currentSessionId = null): void
    {
        $query = DB::table((string) config('session.table', 'sessions'))
            ->where('user_id', $userId);

        if ($currentSessionId !== null) {
            $query->where('id', '!=', $currentSessionId);
        }

        $query->delete();
    }
}
