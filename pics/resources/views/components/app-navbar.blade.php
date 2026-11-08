<header class="sticky top-0 z-30 px-2 pt-3 pb-3 sm:px-6">
    <div class="mx-auto flex w-full max-w-7xl items-center gap-3 sm:gap-4">
        <a
            href="{{ route('home') }}"
            aria-label="Pics home"
            class="flex shrink-0 items-center gap-2.5 rounded-[var(--radius-control)] pr-1"
        >
            <img src="/logo.svg" alt="" class="h-7 w-7" />
            <span class="hidden font-heading text-xl font-semibold tracking-[-0.01em] text-[var(--ink)] sm:inline">Pics</span>
        </a>

        <nav aria-label="Primary" class="flex min-w-0 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface-strong)] px-2.5 py-2 shadow-[var(--glass-shadow),_var(--glass-inset)] backdrop-blur-[var(--blur)] sm:px-4">
            <form
                role="search"
                action="{{ route('home') }}"
                method="get"
                class="hidden min-w-0 items-center gap-2 rounded-[999px] border-0 bg-transparent px-4 py-[0.6rem] md:flex md:w-56 lg:w-64 xl:w-80"
            >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="h-[1.1rem] w-[1.1rem] shrink-0">
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-4.2-4.2" />
                </svg>
                <input
                    type="text"
                    name="q"
                    placeholder="Search"
                    aria-label="Search photos"
                    class="w-full min-w-0 appearance-none border-0 bg-transparent px-0 py-[0.6rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-soft)]"
                />
            </form>

            <a
                href="{{ route('home') }}"
                aria-current="page"
                aria-label="Photos"
                class="flex items-center gap-2 rounded-[var(--radius-control)] bg-[var(--accent)] px-3 py-2 text-sm font-semibold text-[var(--accent-ink)] transition duration-[var(--duration-quick)] sm:px-4 sm:text-[0.9375rem]"
            >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="h-[1.1rem] w-[1.1rem] shrink-0">
                    <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
                    <circle cx="9" cy="9" r="2" />
                    <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
                </svg>
                <span class="hidden sm:inline">Photos</span>
            </a>
            <a
                href="#"
                aria-label="Albums"
                class="flex items-center gap-2 rounded-[var(--radius-control)] px-3 py-2 text-sm font-semibold text-[var(--ink-soft)] transition duration-[var(--duration-quick)] hover:bg-[var(--wash)] hover:text-[var(--ink)] sm:px-4 sm:text-[0.9375rem]"
            >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="h-[1.1rem] w-[1.1rem] shrink-0">
                    <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
                </svg>
                <span class="hidden sm:inline">Albums</span>
            </a>
        </nav>

        <div class="ms-auto flex shrink-0 items-center gap-1">
            <button
                type="button"
                aria-label="Upload image"
                title="Upload image"
                class="grid h-[2.6rem] w-[2.6rem] place-items-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)] transition duration-[var(--duration-quick)] hover:bg-[var(--accent-strong)]"
            >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="h-[1.3rem] w-[1.3rem]">
                    <path d="M5 12h14" />
                    <path d="M12 5v14" />
                </svg>
            </button>
            <button
                type="button"
                aria-label="Help and feedback"
                title="Help and feedback"
                class="grid h-[2.6rem] w-[2.6rem] place-items-center rounded-full text-[var(--ink-soft)] transition duration-[var(--duration-quick)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
            >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="h-[1.3rem] w-[1.3rem]">
                    <circle cx="12" cy="12" r="10" />
                    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                    <path d="M12 17h.01" />
                </svg>
            </button>
            <button
                type="button"
                aria-label="Settings"
                title="Settings"
                class="grid h-[2.6rem] w-[2.6rem] place-items-center rounded-full text-[var(--ink-soft)] transition duration-[var(--duration-quick)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
            >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="h-[1.3rem] w-[1.3rem]">
                    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
                    <circle cx="12" cy="12" r="3" />
                </svg>
            </button>
        </div>
    </div>
</header>
