# Orbit Interviews

Mobile-first interview **tracker** for candidates and admins. Candidates record interviews already arranged with companies; Orbit does not book or cancel anything with the companies.
Live: https://orbit-interviews.onrender.com · Repo: https://github.com/chandu-Scripts/orbit-interviews (public repo: never commit personal data, phone numbers or secrets) · Full docs: `README.md`.

## How the user works
- Writes in Tenglish (Telugu + English). Reply in the same style: short, direct.
- Step by step. Often says "tell me what you understood, don't implement anything": then only explain and wait for "ok / yes / go ahead".
- After approval: new feature branch, implement, run tests. **Merge to `main` and push only when asked** ("main lo merge chesi push chey"). Render auto-deploys on push; the user then asks "deploy check chey".
- Always say what you could not verify (real iPhone keyboard, blur/flip performance, mobile layout on a device, production Google login).
- Never put passwords, DB URLs or keys in chat, files, URLs or screenshots.

## Stack and layout
Node 24+ (ESM, `.mjs`), almost no dependencies (`pg` only; dev: `@electric-sql/pglite`). No build step. Vanilla JS frontend.

| Path | Role |
|---|---|
| `server.mjs` | One-file HTTP server: security headers, sessions, rate limit, CSRF/origin checks, OAuth (Google or Supabase PKCE), all `/api/*` routes, static asset whitelist, `--demo` mode. `createApp(options)` is exported for tests. |
| `lib/store.mjs` | Postgres store (`createStore`). `pg` pool for a `postgres://` URL, PGlite otherwise (`:memory:` in tests). Transactions take `pg_advisory_xact_lock(7371)`. Validation, capacity, audit log, admin/user ops, account summary/export. `?` placeholders are converted to `$n`. |
| `lib/supabase-auth.mjs` | Supabase Google PKCE: `authorize`, `exchange` (verifies identity via `/user`; user_metadata never grants roles). |
| `lib/export.mjs` | `interviewsCsv` (formula-injection safe), `exportJson`, IST formatting. |
| `db/schema.sql` | `users, interviews, settings, audit, sessions`; RLS enabled with no policies. Applied idempotently at startup. Times are UTC epoch ms in BIGINT. |
| `public/` | `index.html` (shell, `#editor`, `#confirm-dialog`, `#slot-window` dialogs, `#profile-menu`), `app.js` (whole UI, dense one-line-style code), `slots.js` and `notify.js` (pure helpers, shared with tests), `styles.css`, manifest + icon. |
| `tests/` | `store`, `http`, `export`, `slots`, `notify`, `supabase-auth` tests (49, Node test runner, in-memory PGlite). |
| `render.yaml` | Render web service (free), `healthCheckPath: /api/me`, secrets set in the dashboard. |
| `.claude/skills/frontend-design`, `.agents/skills/...` | Installed design skill (don't edit). |

API routes (all JSON, non-GET need `Origin` = APP_ORIGIN, `X-CSRF-Token`, `Content-Type: application/json`): `/api/me`, `/api/interviews` (GET/POST), `/api/interviews/:id` (PUT/DELETE), `/api/interviews/:id/restore`, `/api/availability?start&end`, `/api/me/profile|summary|export|sessions/revoke`, `/api/admin`, `/api/admin/capacity`, `/api/admin/users/:id`, `/api/logout`, `/api/demo-login` (demo only), `/auth/google`, `/auth/google/callback`, `/auth/supabase/callback`. A new frontend file must be added to the `assets` whitelist in `server.mjs`.

Production env (Render dashboard): `NODE_ENV=production`, `ADMIN_WHATSAPP` (admin's WhatsApp number with country code, for the Notify button), `AUTH_PROVIDER=supabase`, `APP_ORIGIN` (https, no trailing slash), `DATABASE_URL` (Supabase Session pooler), `ADMIN_EMAILS`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`. Production refuses to start without `DATABASE_URL`, and refuses demo mode.

## Commands
- `npm.cmd test` (run before every commit).
- `npm.cmd run demo` → http://localhost:4317 with fictional accounts and `data/demo-pg`.
- `npm.cmd start` reads `.env` (copy `.env.example`).
- Windows: use `npm.cmd`. For multi-line edits write a script with the Write tool; files may be CRLF, so normalise `\r\n` before exact-string replaces. PowerShell: avoid fragile quoting, prefer scripts.

## Business rules (don't break)
- Display/enter IST (UTC+5:30), store UTC. Times in 15-minute steps, max 12h, same day.
- An interview occupies whole 30-min slots (start floored, end ceiled): 11:00-11:45 blocks 11:00-12:00. Same logic in SQL (`OCC_START/OCC_END`) and in `slots.js` (`occupiedWindow`, `peakIn`). Slots cover the full day, 12:00 am-11:30 pm IST (48 slots, `FIRST_SLOT_MIN=0`, `SLOT_COUNT=48`); `freeRun` stops at the end of the day, and a booking ending at midnight is entered as end `00:00` (next day) in the desktop editor.
- Slot grids: `/api/availability` intervals carry `mine` (caller's own interviews); `slotState` shows own slots as booked even when capacity has room, others see them available until capacity is full. `withoutOwn` drops the viewer's own interval first (capacity > 1). Admin grid marks only the admin's own interviews (server still rejects a busy candidate on save).
- Global `capacity` (admin setting) counts max simultaneous scheduled interviews; each candidate may have only one scheduled interview at a time. New interviews must be in the future.
- Optimistic concurrency: PUT/DELETE must send current `revision`; mismatch → 409.
- Statuses: scheduled / completed / cancelled. Removal is soft (`deleted=1`), admin can restore (re-validates).
- Users: pending → approved/rejected/blocked/removed. Admin only assigned at first login via `ADMIN_EMAILS`. Non-approved users have sessions deleted. Candidates see only their own interviews; availability exposes intervals only.
- Sessions: opaque, hashed, 24h, HttpOnly cookie `orbit_session`. Rate limit 300 req/min per IP (see README, Hosting).

## Frontend rules
- **CSP: `script-src 'self'; style-src 'self'`**. No inline `<script>`, no `style=""` attributes. Use classes or `el.style.setProperty(...)` (CSSOM is allowed). Escape all user text with `escape()`.
- Single `state` object, `shell()` re-renders the page; use `updateSchedule()` for date/week changes (no full re-render). One delegated click handler on `data-action` / `data-view` / `data-date`; submit handler for `interview-form`, `capacity-form`, `glass-booking`.
- `isMobile()` = `max-width:720px`: **Add interview (all buttons) opens the glass window on every screen size**; View/Edit interview opens the glass window on mobile and the `#editor` dialog on laptop. The inline "Find your space" card (flip form) is laptop-only. Button hover moves only `transform` (glow = faded `::before`; no gradient swap/filter/box-shadow animation). Never reuse the state class names `.booked/.available/.past` for containers (the success screen container is `.booked-view`).

### Glass theme (whole app)
- Animated pastel mesh (`body::before`, `mesh-drift`). Tokens: `--glass-fill`, `--glass-fill-strong`, `--glass-tile`, `--glass-edge`, `--glass-blur`, `--glass-shadow`, `--tile-shadow`. Brand blue `#4355dc`.
- Blue animated rim: `@property --shine`, `::after` masked conic-gradient, `shine-spin`. Header, sidebar and `.stats article` stay static. No backdrop-filter or animation on nested tiles.
- Dialogs wrap content in `.dlg-scroll` (patched `showModal`). Scroll lock is counter-based (`lockScroll/unlockScroll`, `body{position:fixed;top:-scrollY}`), plus `overscroll-behavior:contain`, `scrollbar-gutter:stable`.
- `#slot-window` glass window: panel stack (`cal`, `slots`, `form`, `details`) on two alternating faces, `rotateY(calc(var(--step)*180deg))`; `glassShow/Push/Pop`, `openGlass(day)`, `openGlassInterview(id)`. `visualViewport` sets `--vv-h`/`--vv-top` and `.kbd`. Details panel supports edit, status, remove (confirm) and Change time (own slots count as free via `withoutOwn`).
- Profile menu: Popover API (top layer) with class fallback. `@supports`/reduced-transparency/reduced-motion fallbacks exist.
- Booking success: `showBooked(d)` (tick + `celebrate()` confetti via CSSOM custom props + details + WhatsApp link) in the laptop card back face (`host:'panel'`) or the glass stack (`done` panel). `refreshQuiet()` patches hero/stats/day list/history/slot grid after a new booking instead of `shell()` (which made the page jump). `public/notify.js` (`bookingMessage`, `waLink`) is whitelisted in `server.mjs`; admin number is the `ADMIN_WHATSAPP` env var (never commit a real number; exposed as `adminWhatsapp` to approved users only). WhatsApp button is for candidates only.
- Date fields are NOT native `<input type=date>`: `dateButton()` renders a button (`data-action=pick-date`, `data-value`, `data-min`, `data-target=schedule|editor`) and `openDatePicker()` shows the single `#date-popover` (Popover API; appended inside the nearest `<dialog>` so a modal does not make it inert). Pick updates `state.date`+`updateSchedule()` (schedule) or the hidden `input[name=date]` (editor). Esc/outside/scroll/resize close it.
- A reusable theme prompt for other apps was written in chat (not saved in the repo).

## Git
- Branches: `main` (deployed), plus merged feature branches kept on the remote (`feature/glass-*`, `feature/profile-account`, `postgres-migration`, ...). Create `feature/<name>` from `main`.
- Commits end with the Co-Authored-By line from the harness. Never commit `.env`, `data/`, `tmp/`.

## Known gaps / pending
- **Dark theme**: proposal awaiting answers (default Auto/Light, navy vs black, toggle location, "Reduce effects" toggle). Do not implement before the user answers.
- Ideas not started: `.ics` calendar export + reminders, CI + backups, a full login test on the production domain.
- Google consent screen is still in Testing mode (test users only). Render free sleeps after ~15 min (~50s wake); Supabase free pauses after ~1 week idle.
- `data/archive-*` and `data/backups/` contain personal data (git-ignored); the user must delete them themselves.
- Unverified on real devices: glass UI blur/flip performance, iPhone keyboard behaviour, mobile layout.
- Small items: date picker can cover its field on short screens; Start/End time fields are still native inputs; success screen focuses the title rather than Done; hero "View interview" has no press effect.
- Minor cleanup: dead `.check-slots-button` CSS in `styles.css`.
