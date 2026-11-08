<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}">
    <head>
        @include('partials.head')
    </head>
    <body class="min-h-dvh bg-[var(--bg)] text-[var(--ink)] antialiased">
        <x-app-navbar />

        @php
            $singleUseArt = [
                ['/images/community-core.svg', 'Team line art on a blue tile'],
                ['/images/community-design.svg', 'Design line art on a violet tile'],
                ['/images/community-engineering.svg', 'Engineering line art on a teal tile'],
                ['/images/community-lounge.svg', 'Lounge line art on an amber tile'],
                ['/images/community-profile.svg', 'Community line art on a neutral tile'],
            ];
            $coverArt = ['/images/social-cover.svg', 'Violet and indigo dusk gradient artwork'];
            $galleryItems = array_merge($singleUseArt, array_fill(0, 7, $coverArt));
        @endphp

        <main class="mx-auto w-full max-w-7xl px-4 pb-16 sm:px-6">
            <h1 class="px-1 pt-5 pb-4 font-heading text-[1.375rem] font-semibold tracking-[-0.01em] text-[var(--ink)]">Photos</h1>

            <section aria-label="Photo grid" class="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                @foreach ($galleryItems as [$src, $alt])
                    <figure class="group relative aspect-square overflow-hidden rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] transition duration-[var(--duration-quick)] hover:border-[var(--line-strong)] hover:shadow-[var(--glass-shadow)]">
                        <img
                            src="{{ $src }}"
                            alt="{{ $alt }}"
                            loading="lazy"
                            decoding="async"
                            class="h-full w-full object-cover transition duration-[var(--duration-quick)] group-hover:scale-[1.04]"
                        />
                    </figure>
                @endforeach
            </section>
        </main>
    </body>
</html>
