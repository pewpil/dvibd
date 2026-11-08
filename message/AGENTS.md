# `message` Project Context

This file contains context specific to the `message` application. Repository-wide standards and instructions live in the repository root `AGENTS.md`.

## Application Overview
- **Framework & Runtime**: Next.js 16 (App Router, React 19), running on Node. Type check with `npx tsc --noEmit` or `npm run typecheck` from `message/`.
- **Dev Port**: `3005`, set in the `dev` and `start` scripts (`next dev -p 3005`).
- **App icon**: `public/icon.svg` is the sky-blue speech bubble taken from `dvibd/gui/src/assets/components/dvibd/home/landing/product/message.svg`. `layout.tsx` serves the browser tab through `metadata.icons`, and the login and signup pages render the same file inside `Link#authBrand` (`img#authBrandIcon`, `2rem` square), so the pages match the tab.
- **Root Layout**: `src/app/layout.tsx` is a Server Component. It exports `metadata` (`title: "Message"`, `description: "dvibd messaging"`) and renders `<html lang="en">`, `<body>`, and a `<div id="app">` wrapper that wraps children in `AuthProvider`.
- **Auth**: this app has its own backend and shares only `orm/` (Prisma) and `db/` (Postgres) with the rest of the repository. It never proxies through `dvibd/api/`.

## Identity and E2EE
- There is one dvibd account per person across `social`, `message`, `mail`, and future apps. All apps use the shared `User` table, so a social account can sign in to `message` with the same credentials. Do not add app-local user tables or duplicate identities. Fixtures should reuse the social fixture users rather than create message-only people.
- The "End-to-end encrypted" notice in `ConversationInfo` is placeholder copy. Messages are currently stored as plaintext in Postgres. Real E2EE is a future project and requires client-side encryption, ciphertext-only storage, key management, and a decision about server-side search. Do not claim or implement E2EE by writing plaintext into a field named encrypted.

## Auth Architecture
- `src/proxy.ts` is the route guard (**not** `middleware.ts`; Next.js 16 renamed the convention, and the edge runtime is unavailable in `proxy`). Netlify compiles it into an Edge Function, so it verifies the session cookie's signature and expiry through `verifyRefreshToken` and never touches the database: the middleware module graph must stay free of `db.ts` and the generated client, or the edge bundling either carries `pg` into the Deno runtime or fails nondeterministically while evaluating it. Database-backed revocation is enforced by the Route Handlers instead (`/api/session` answers with `user: null`, driving the client-side redirect). It redirects anonymous visitors to `/login` with a `?from=` hint, bounces authenticated visitors away from `/login` and `/signup`, and excludes `/api/*` plus static assets.
- Route Handlers live under `src/app/(auth)/api/<name>/route.ts`. Only `(auth)` is a route group and is stripped from the URL; `api/` is a real path segment and **is** part of it, so these resolve to `/api/login` and friends.
- Conversation, upload, and SSE Route Handlers live under `src/app/api/...` and resolve to `/api/...`. The proxy passes every `/api/*` request through; each handler enforces the session and returns JSON 401/403 responses rather than redirecting.
- Endpoints: `POST /api/login`, `POST /api/signup`, `GET /api/session`, `POST /api/logout`.
- **Pages and route handlers cannot share a URL**, even when their HTTP methods differ. `(auth)/login/page.tsx` and `(auth)/(endpoints)/login/route.ts` would both resolve to `/login` and the build fails with "Conflicting page and route". That is why the handlers sit under a plain `api/` folder rather than a parenthesized `(api)` group the way `social` uses. Do not "fix" this by renaming `api/` to `(api)`.
- Server modules are in `src/server/`: `config.ts` (zod-validated env; the local scripts export `LOCAL_ENV=1`, so localhost runs lock to the dev defaults and ignore the environment, per the root `AGENTS.md` env policy), `db.ts` (Prisma client with a dev-mode global singleton and a one-connection pool), `jwt.ts` (edge-safe JWS issue/verify and cookie constants; imports only `jose` and `config`), `tokens.ts` (DB-backed refresh-token records and rotation; re-exports the `jwt.ts` surface for the Route Handlers), `session.ts` (`readSession`), `user.ts` (`SafeUser`, `USER_SELECT`, including `avatarUrl`, `bio`, `website`, `headline`, `lastSeenAt`), `auth.ts` (`server-only` facade).
- Session strategy: refresh token (30 days) in the httpOnly cookie `message.session`; access token (15 min) returned in the response body and kept in client memory.
- `src/contexts/AuthContext.tsx` is the client provider. Page files must stay client-safe: never import `src/server/*` into a Client Component. Route Handlers may.
- Password hashing uses native `bcrypt`. `tsconfig.json` sets `allowImportingTsExtensions` so the generated `.mts` client can be imported.
- The ORM generator for this app is `message-client`, outputting `src/server/generated` (gitignored). Regenerate with `cd orm && npm run generate`.

## Deployment
`netlify.toml` sits beside `package.json`, so the Netlify base directory is `message`. It publishes `.next` and relies on Netlify injecting its Next.js runtime automatically, so `@netlify/plugin-nextjs` must not be added to `package.json`. The build command runs `npm --prefix ../orm ci && npm run generate` first, because `src/server/generated` is gitignored and missing from a fresh clone. `prisma generate` needs no environment and falls back to `orm/config.ts`'s local URL because it does not connect; there is no `orm/.env` and no dotenv, and the app runtime env still comes from Netlify/`process.env`, not from `orm/`. Its masked-secret guard deviates from the other apps: where they unset `DATABASE_URL` and `DIRECT_URL` and fall through to `orm/config.ts`'s local URL, this command unsets `DIRECT_URL` and exports a build-only placeholder `DATABASE_URL`. The real value is unnecessary at build time because nothing connects, and `config.ts` reads `process.env[name]` dynamically, so no value is ever inlined into bundles. After `next build` the command rewrites `.next/standalone/.env` to the dev defaults, because the runtime plugin unconditionally requires that file when creating the edge handler, while a copied-through one would carry the machine's real `DATABASE_URL` into the shipped artifact. The rewrite also removes any need for a local `.env` file: `next dev` resolves everything through the `config.ts` defaults, and `message/.env` should not exist. A local `netlify deploy --prod` must additionally run with placeholder `DATABASE_URL` and `JWT_SECRET` exported in the invoking shell, because the edge-bundling step evaluates the middleware graph in a process that inherits the CLI's environment rather than the build command's shell, and the site-injected values there are unusable masked strings. On Netlify-hosted builds none of this fires, since injected values are unmasked and real.

Netlify reports `src/proxy.ts` as `ƒ Proxy (Middleware)` and runs it as an Edge Function, which is the one runtime here that is not Node. This is verified deployed on `message-dvibd`: the edge bundle is built from `jwt.ts` and carries no `pg` or generated client, and the anonymous, authenticated, and revoked-cookie paths were each exercised against the live site.

Uploads use Netlify Blobs (`message-uploads`) in production and a gitignored `.uploads/` directory under `LOCAL_ENV=1`. The route limits uploads to 5 MB. SSE route handlers stream for about 25 seconds and rely on EventSource reconnect; a closed stream is not a failed request.

## Current Implementation State
- `src/app/page.tsx` is the message workspace. It is a Client Component (`"use client"`) named `MessagePage`, and is the only page without a page-level auth check; `src/proxy.ts` still redirects anonymous visitors to `/login`.
- The workspace fetches `GET /api/conversations` on mount, loads the active thread and info from `GET /api/conversations/[id]/messages` and `/info`, marks it read, and refetches the workspace after sends, joins, leaves, mutes, and SSE events. `src/lib/chatApi.ts` is the client fetch layer.
- `src/app/(auth)/login/page.tsx` and `src/app/(auth)/signup/page.tsx` are the auth pages. Both are Client Components. The login page wraps its form in `<Suspense>` because it reads `useSearchParams`, which Next.js 16 requires for static prerendering.
- `src/app/(auth)/api/` holds the four Route Handlers listed under Auth Architecture.
- There is no `src/middleware.ts`. The guard is `src/proxy.ts`.
- `src/components/` holds six components, all flat, with no subdirectory: `AppRail.tsx`, `AccountPanel.tsx`, `ConversationsList.tsx`, `CurrentConversation.tsx`, `ConversationInfo.tsx`, `ThemeToggle.tsx`.
- `src/hooks/useStuckScroll.ts` is shared by all three columns; see the `sticky-scroll-headers` skill. `src/hooks/useConversationEvents.ts` opens the SSE stream for the active thread, advances its cursors on message and receipt events, and reconnects with the latest cursors; the page dedupes messages by id. `src/hooks/useMediaQuery.ts` backs the `wideLayout` and `desktopLayout` flags described under Responsive Layout and Units.
- Conversation data is in Postgres. `src/data/fallback.ts` is gone. `message/scripts/seed.ts` creates the shared community channels and fixture messages, and `src/server/demoContent.ts` creates direct threads, channel joins, and messages at signup.
- Server modules: `conversations.ts` (workspace, info, join/leave/mute, direct creation, people search), `messages.ts` (paging, send, read, SSE polling), `storage.ts` (local `.uploads` in dev and Netlify Blobs in production), `events.ts` (presence heartbeat), `format.ts`, `api.ts` (session and HTTP helpers), and `demoContent.ts`. Shared wire types live in `src/types/message.ts`.
- Route Handlers under `src/app/api/` expose conversations, messages, read/join/leave/mute, direct creation, SSE, uploads, and `GET /api/users` people search. The `src/app/(auth)/api/` handlers remain auth-only.
- `ConversationsList` search switches the filter tabs to All / People / Messages while the query is non-empty and restores All / Unread when it clears. People calls `GET /api/users?query=`, which returns every shared-database user matching by name, handle, headline, or bio with self and either-direction blocks excluded, so the list deliberately has no result cap and is not limited to existing conversations. A leading `@` on a handle query is optional and stripped before matching; the Messages filter also matches direct-conversation handles. Messages filters the current source's conversations, All combines both groups, and selecting a person creates or opens the direct conversation, switches the source to direct, clears the search, and focuses the direct rail trigger on mobile. The page debounces people search by about 250 ms, aborts stale requests, client-filters the returned rows against the current query, and reports loading, error, and empty states without touching the page-level conversation error.
- Direct conversation rows show the participant `@handle` beside the title, and the thread header shows it under the name; channels show no user handle. A loaded direct conversation with no messages shows "You haven't messaged @handle before. Say hello to start the conversation.", a thread still loading shows "Loading messages..." so the new-chat prompt never flashes for an existing thread, and channels keep the neutral "No messages yet. Say hello."
- Search results, the opened conversation, and the new-chat prompt are announced through persistent status regions; selecting a person on desktop moves focus to the composer, and the filter row is a labelled toggle group rather than an ARIA tablist.
- Uploads are limited to 5 MB, allowlisted by MIME type, stored under a gitignored `.uploads/` directory locally and in the `message-uploads` Netlify Blobs store in production. `GET /api/uploads/[id]` checks the session and conversation membership before serving bytes.
- SSE keeps a connection for about 25 seconds, polls every 2 seconds, sends `ready`, `message`, `receipt`, and `error` events, and relies on EventSource reconnect. Netlify may close the function earlier; reconnect is expected.

## File Mirroring
The app uses both sanctioned patterns, so match whichever the neighbouring file uses:
- **Co-located** for routes. `src/app/page.tsx` imports `./page.module.css`, the co-located `src/app/page.module.css`.
- **Mirrored** for components. Every component under `src/components/` has a same-named module under `src/styles/components/` (e.g. `src/components/ConversationsList.tsx` <-> `src/styles/components/ConversationsList.module.css`), imported as `../styles/components/ConversationsList.module.css`.
- **Co-located is the only page module**: `src/styles/app/` and its unused `page.module.css` duplicate were removed. Do not recreate a mirrored copy of a route's co-located module.
- Global styles are `src/app/globals.css`, imported once by `src/app/layout.tsx`.

## Theme Architecture
- Ported from `social`'s `ThemeToggle`, reimplemented idiomatically for React 19 rather than copied. Precedence is unchanged: cookie for server render, then `localStorage`, then `prefers-color-scheme`.
- `src/theme.ts` is a plain module (no `"use client"`) holding `THEME_KEY`, `THEME_ROOT_ID`, the `ThemeName` type, and `resolveThemeCookie`. It must stay non-client: `src/app/layout.tsx` is a Server Component and cannot call a function imported from a `"use client"` module, which throws `Attempted to call ... but ... is on the client`.
- `src/contexts/ThemeContext.tsx` is the client provider plus `useTheme`. `ThemeProvider` is mounted in `src/app/layout.tsx` outside `AuthProvider`.
- `ThemeToggle` takes an optional `fixed` boolean, applied as a variant class alongside the id (`button#themeToggle.placementFixed`). Omit it for in-flow placement (the rail) and pass it on the auth pages. It reads no theme props, so it can be dropped into any depth.
- The control is an **icon**, not a labelled pill: a moon glyph while the current theme is light, a sun glyph while it is dark, so the glyph always shows the theme it switches *to*. `aria-label` and `title` carry the same "Switch to X mode" wording, and the glyphs are `aria-hidden="true"`, which is what keeps the accessible name unambiguous now that there is no visible text. Both apps draw the same two paths, in `social`'s existing `iconProps` style (24px viewBox, `currentColor`, stroke 2, round caps and joins).
- **No flash of wrong theme**: `layout.tsx` is async and awaits `cookies()`, then sets `data-theme` on `div#app` only when the cookie is present and valid. Omitting the attribute lets the `prefers-color-scheme` media query in `globals.css` decide, which is how a first-time visitor with a dark system theme still gets the correct first paint. The cost is that `/login` and `/signup` became dynamic (`ƒ`) instead of static (`○`).
- `initialTheme` is the cookie value or `"light"`. The first client render therefore always matches the server HTML, so the label never triggers a hydration mismatch; the provider corrects it to the resolved value in an effect.
- The two dark paths in `globals.css` (`div#app[data-theme="dark"]` and the media query) must declare identical tokens; they are standardized at `--surface: rgba(255, 255, 255, 0.06)` since the 2026-10-20 GUI overhaul, matching `social`. Keep them in sync if either changes.

## GUI Overhaul (2026-10-20)
The GUI follows the "Indigo dusk" system shared with `social`. The palette values (`#f2f3f8` / `#0c0d14`, accent `#6d5dfc` / `#8b7dff`) did **not** change; the rework restructured tokens and redistributed surface treatments:
- **Accent, not primary.** Every `--primary` / `--primary-strong` / `--primary-soft` reference was renamed to `--accent` / `--accent-strong` / `--accent-soft` across all modules. **`--accent-ink`** (`#ffffff` in both themes) is the text/icon color on accent fills (active tabs, unread badges, hovered new-conversation button, submit buttons); the empty `--surface-hover` token was removed from `globals.css`. Generic hovers use the neutral **`--wash`**; accent fills are reserved for live state: selected rows, active tabs, unread badges, receipts, the encryption notice, and outgoing bubbles.
- **Presence and danger semantics.** `--success` (online, away subtitle) and `--idle` color the avatar presence dots; `--danger` colors the log-out row, the block/leave button, and auth error boxes. Recolor these in `globals.css` only, never in component modules.
- **Radius scale**, never one value everywhere: `--radius-panel` (1rem) for glass chrome and the account-panel groups, `--radius-control` (0.625rem) for bubbles, buttons, inputs, chips, and error boxes, `999px` only for pills (unread badge, role badge, round icon buttons and inputs).
- **Glass chrome vs paper content.** Glass (fill + blur + edge highlight via `box-shadow: var(--glass-shadow), var(--glass-inset)`) belongs only on chrome: the three sticky column headers (`header#conversationsHeader`, `header#conversationHeader`, `section#profileCard`), `footer#composer`, `header#panelHeader`, and the auth cards (`section#login`, `section#signup`). The rail stays a borderless transparent column; it must never be contained in a card. Everything else is paper: conversation rows, message bubbles, participant rows, shared files and links, and panel sections carry flat fills (`--surface`, `--accent-soft` for selection) with no borders; adjacent rows separate with hairline dividers (`> li:not(:first-child) > * { border-top: 1px solid var(--line) }`), and row hovers use square fills so dividers stay flush. The date separator is bare centered text, not a chip.
- **Sticky contract unchanged.** Column roots still use the `&::before { height: var(--header-offset) }` spacer, `.stuck` still flattens only the top corner radius, and the composer stays `position: sticky; bottom: 0` at the bottom of its column scroller.
- **Fallbacks are token-level** in `globals.css`: `@media (prefers-reduced-transparency: reduce)` swaps fills for opaque colors and zeroes `--blur`; `@supports not (backdrop-filter: blur(1px))` raises fill alphas; `:where(...):focus-visible` gives every control the accent ring (inputs keep their softer border-color rule with a light outline); `@media (prefers-reduced-motion: reduce)` collapses every transition.
- Copy follows the interface-writing standard: sentence case (`Channel members`, `Shared files`, `Leave channel`, `Block contact`, `Report a problem`), no spaced em dashes in fixtures, and no middle-dot (` • `) meta joins; multi-fact subtitles use commas.

## Header Surface
All three column headers (`header#conversationsHeader`, `header#conversationHeader`, `section#profileCard`) use `background: var(--surface-strong)` plus `-webkit-backdrop-filter` and `backdrop-filter` of `blur(var(--blur))`, declared in the base rule so the frost is always present. `footer#composer`, `header#panelHeader`, and the auth cards share the same treatment, plus `box-shadow: var(--glass-shadow), var(--glass-inset)` for the edge highlight. This is a deliberate deviation from the translucent `--surface` used by the message stream and list rows, chosen because the stronger surface reads better as chrome.

Two consequences to keep in mind before changing it:
- The `blur` is now unconditional, so the `.stuck` variant only flattens the top corner radius. Do not re-add a blur to `.stuck`; it would be a duplicate. `.stuck` is still the signal that the header has pinned, produced by `useStuckScroll`.
- In the light theme `--surface-strong` is `rgba(255, 255, 255, 0.92)`, which is nearly opaque, so the headers read as solid white panels and the blur contributes little over the light `--bg`. In the dark theme it is `rgba(255, 255, 255, 0.1)` and the frost does read. If the headers should stay translucent in the light theme while keeping the always-on blur, that is a one-token change per header (`--surface-strong` back to `--surface`) rather than a structural one.

## Message App Layout Structure
`src/app/page.tsx` renders `main#messageLayout` (from `page.module.css`, referenced as `id={style.messageLayout}`) as a three-track grid containing three direct children:
- **Leftmost division**: `AppRail` renders `nav#appRail`. A borderless, transparent rail holding, top to bottom: the profile picture, the direct-conversation list selector, a horizontal rule, the community list, another horizontal rule, and the theme toggle. Every one of those is a **selection** of what the middle division shows, and the rail holds no other state: no popover, no auth or logout logic (those moved to `AccountPanel`). Selecting a different source replaces the middle panel's content; selecting the already-active source reopens the panel on narrow layouts instead of being a no-op, so the rail can always bring the list back. Each trigger carries `aria-pressed`, plus `aria-expanded` and `aria-controls` pointing at `div#panelRegion`. Width is `--rail-width` in `page.module.css` (`4rem`, capped at `min(4rem, 20vw)` below `60em`), so the icons do not scale with window width. Every control keeps the same `2.5rem` square rhythm, so the rail width is a spacing decision rather than a constraint imposed by any one control.
- **Cross-module alignment invariant**: every column root uses an `&::before { height: var(--header-offset) }` scroll spacer so its sticky header can travel upward and pin. That spacer is what places each header's *initial* top edge at `--header-offset` below the column top, and `nav#appRail` uses the same `var(--header-offset)` as its `padding-top`, so the profile picture lines up with the column headers at rest. `--header-offset` is declared once on `main#messageLayout` in `page.module.css` (`2.5vh`); all five consumers (four spacers plus the rail padding) reference it. Do not reintroduce a literal `2.5vh` in any of those places or the rail drifts out of alignment with the columns. The columns' separate `padding-bottom: 2.5vh` is an unrelated value that happens to match.
- **Middle division**: wrapped in `div#panelRegion`, one of two mutually exclusive components chosen by the single `activeSource` state in `page.tsx`. The source is a single string with three kinds of value: the `"account"` and `"direct"` sentinels, or a community id, so "which thing is showing" is one piece of state rather than a boolean plus an id. `panelOpen` is separate state that only controls whether the middle division is visible as an overlay drawer below `60em`; above that breakpoint the panel is always in the grid.
  - `ConversationsList` renders `section#conversations` for the `"direct"` and community sources. Lists the active source's conversations (user-to-user, or one community's channels), plus a search bar, filter tabs, and a new-conversation trigger. Its header title and tab set are props supplied by the page, because the mixed All / Direct / Channels / Unread tabs are meaningless once the list is always one kind or the other. It takes `onClose` and `closeButtonRef`, and renders `button#panelClose` in its header; that button is hidden at `min-width: 60em`.
  - `AccountPanel` renders `section#accountPanel` for the `"account"` source, which is what the profile picture selects. It **replaces** the conversation list rather than overlaying it, and selecting it leaves the active conversation untouched, so closing the account drawer on mobile returns to the same thread. Its header uses the real session profile from `useAuth().user`: `avatarUrl`, `displayName`, `username`, `headline`, `bio`, `website`, and `email`. The account actions remain inert except Log out. It takes the same `onClose` and `closeButtonRef` props and hides its close button above `60em`.
- **Right division**: `div#conversationArea`, which carries the `infoOpen` class variant to toggle width. It contains:
  - `CurrentConversation` renders `section#current`: the active thread, with a header (partner or channel details, presence status, action buttons), the message stream (bubbles, timestamps, sender details, delivery and read receipts), and the composer (attachment actions, text input, emoji trigger, send button).
  - `ConversationInfo` renders `aside#information`, rendered **only when `infoOpen` is true**. Holds the partner or channel profile and description, the participant list, shared media and documents and links and files, and conversation settings, notification and mute toggles, and conversation actions. It receives `overlay={!desktopLayout}` and, when overlaying, exposes `role="dialog"` with `aria-label="Conversation details"`.

Because the aside and the middle division are both conditional, layout work must handle `section#conversations` or `section#accountPanel` in the middle slot. Both are `<section>` roots with identical column geometry (`width: 100%`, `height: 100%`, flex column, `padding-bottom: 2.5vh`) and both use the `--header-offset` spacer plus a sticky `header` with the `.stuck` variant, so they are interchangeable inside `div#panelRegion`.

## Responsive Layout and Units
Three breakpoints, all declared in `em` so they respond to text zoom:

- **Desktop, `min-width: 75em`**: the three-track grid `rail | conversations/account | conversationArea`. `ConversationInfo` sits inline beside the thread and narrows it to `--section-width` (`64%`). The rail is `4rem` and never collapses.
- **Tablet, `min-width: 60em` and `max-width: 74.99em`**: the rail and the middle panel stay in the grid; `ConversationInfo` becomes an absolutely positioned overlay drawer pinned to the inline end of `div#conversationArea` (`width: min(24rem, 92%)`, own scroller, `overscroll-behavior: contain`).
- **Mobile, below `60em`**: `main#messageLayout` becomes a two-track grid of `rail | conversationArea` and `height: 100dvh`, so the page itself never scrolls and each column scrolls independently. `div#panelRegion` is `position: fixed` from the rail's right edge to the viewport edge (`inset-block: 0`, `width: calc(100% - var(--rail-width))`), hidden with `display: none` until `panelOpen` adds `.drawerOpen`. The list and account panel therefore become overlay drawers that never cover the rail, while `ConversationInfo` remains an overlay inside the conversation area. The composer pads for `env(safe-area-inset-bottom)`.

`src/hooks/useMediaQuery.ts` is a `useSyncExternalStore` hook with a `false` server snapshot. `page.tsx` uses `wideLayout` (`(min-width: 60em)`) and `desktopLayout` (`(min-width: 75em)`) to decide drawer semantics, `role="dialog"` on `div#panelRegion`, and whether selecting a conversation should close the panel and return focus to the rail trigger. Drawers are labelled, non-modal dialogs: there is no focus trap, opening one moves focus to its close button, closing it returns focus to the rail trigger, and Escape closes the info overlay first, then the panel.

Units follow the repository `sizing-units` model. `rem` covers type, line heights, text-adjacent padding, control heights, text-block gaps, and radius tokens. `px` covers borders and hairlines, shadow offsets and blur, backdrop blur (`--blur: 14px`, `--blur-strong: 24px`), focus outlines (`2px`), scrollbars (`6px`), and icon glyphs. Layout widths, tracks, and gaps use percentages, `vw`, and `dvh`. Icon-only chrome inside the mobile query is capped with `min(rem, vw)` so 200% text at 320px cannot force horizontal overflow, and the rail uses `min(4rem, 20vw)`. There is no root `font-size` reset. Auth pages size the card with `width: min(100%, 26rem)` and `clamp()` padding instead of a breakpoint, so `/login` and `/signup` stay single-column from 320px up with no overflow.

## Endpoint Standards
Auth endpoints are listed under Auth Architecture. Each handler carries a comment above it giving the verb and URL, e.g. `// POST /api/login`. Do the same for every new endpoint, per the repository root `AGENTS.md`.

Conversation, upload, and SSE endpoints live under `src/app/api/`:

- `GET /api/conversations`
- `POST /api/conversations/direct`
- `GET /api/users`
- `GET /api/conversations/[id]/info`
- `GET /api/conversations/[id]/messages`
- `POST /api/conversations/[id]/messages`
- `POST /api/conversations/[id]/read`
- `POST /api/conversations/[id]/join`
- `POST /api/conversations/[id]/leave`
- `PATCH /api/conversations/[id]`
- `GET /api/conversations/[id]/events`
- `POST /api/uploads`
- `GET /api/uploads/[id]`

## Agent Skills and This App's Stack
The repository root `.agents/skills/` carries three Vercel skills that exist for this app. Restore them with the repository root restore command documented in the root `AGENTS.md`; they are registered repo-wide, so apply them only when working in `message/`.

All skills are installed in the repository-level `.agents/skills/` and are discovered in every session, so none of them are scoped to this directory. Five are relevant here, selected by framework rather than by folder. This app is React 19 on the Next.js App Router, which makes it the current match for the React and Next.js skills:

- `vercel-react-best-practices` and `vercel-composition-patterns` fit this app directly.
- `nextjs-app-router-patterns` covers route handlers, Server Components, streaming, and parallel routes. This app now has Route Handlers under `src/app/(auth)/api/`, so use it when adding endpoints or routes.
- `web-design-guidelines` is a review-time wrapper that fetches its rules from a remote URL on every use, so it needs `webfetch` approval each time.
- `api-and-interface-design` is framework agnostic and applies to every endpoint here.

The four React and Next.js skills are valid for this app because of the framework, and would be valid for any future React or Next.js app in this repository with no reinstall. They must not be applied to `dvibd/gui` or `social`, which are SolidJS.

**This app does not use Tailwind CSS.** No Tailwind config or import exists anywhere in the repository, and all three Node apps style through CSS Modules. `web-design-guidelines` phrases many of its rules as Tailwind utilities, so translate rather than apply them literally:

| Guideline says | Equivalent here |
| --- | --- |
| `focus-visible:ring-*` | `:focus-visible { outline: ... }` in the component's module |
| `hover:`, `truncate` | `:hover {}`, `text-overflow` with `overflow` and `white-space` |
| `min-w-0` | `min-width: 0` (still the correct fix for flex children refusing to shrink) |
| `line-clamp-*`, `break-words` | `-webkit-line-clamp` with `display: -webkit-box`, `overflow-wrap` |
| `content-visibility: auto` | the raw `content-visibility` property |

**Framework-specific rules to disregard here.** The `web-design-guidelines` Hydration Safety section assumes React's controlled-input model and `suppressHydrationWarning`, and its state-sync rule suggests **nuqs**, which is a React library. Apply the platform-level guidance (ARIA, focus states, `prefers-reduced-motion`, `Intl.*`, semantic HTML) as written, and treat the React-specific items as advisory only.

**Local standards win on conflict.** The repository root `AGENTS.md` GUI standards override the guideline preference for classes: this repo requires ids rather than classes for styling. Prefer that when the two disagree.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes: APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
