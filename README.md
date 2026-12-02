# Orbit Interviews

A mobile-first interview tracker for candidates and administrators. Candidates record interviews already arranged with companies; Orbit does not book or cancel interviews with those companies.

## Run locally

Requires Node.js 24 or later. Run `npm.cmd install` once; there is no build step.

```powershell
npm.cmd run demo
```

Open **http://localhost:4317**. Select **Explore candidate view**, **Admin view**, or **Approval screen**. Use **Switch demo account** to change roles. Demo mode binds only to loopback, uses fictional accounts, and stores data separately in `data/demo-pg`. It is forbidden when `NODE_ENV=production`.

The candidate dashboard, shared availability, interview creation/editing, cancellation, deletion, approvals, blocking, capacity controls, history, and restoration all use the real local API and database. Demo login is the only authentication shortcut and is absent from normal mode.

## Real Google sign-in

1. Copy `.env.example` to `.env`. Keep `.env` private and untracked.
2. In your Google Cloud project, configure the OAuth consent screen and create an OAuth client of type **Web application**.
3. Set its authorized redirect URI to `http://localhost:4317/auth/google/callback` for local use, or `https://YOUR_DOMAIN/auth/google/callback` for production.
4. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_ORIGIN`, and `ADMIN_EMAILS` in `.env` or the host's secret settings. `ADMIN_EMAILS` is a comma-separated list of verified Google email addresses that should become admins on first sign-in.
5. Run `npm.cmd start`. Normal mode uses the database described under **Database** and never enables demo login.

Do not put passwords or OAuth secrets in chat, source files, URLs, or client-side JavaScript. The client secret stays on the server. If Google consent is in testing mode, add your intended users as test users in Google Cloud. For wider access, complete Google's applicable publishing requirements.

Authentication uses a server-side authorization-code exchange, state bound to a short-lived HttpOnly cookie, PKCE, and Google's HTTPS userinfo endpoint. Only verified email profiles are accepted. Sessions are opaque, hashed in storage, expire after 24 hours, and are revoked when a user is blocked, rejected, or removed. New candidates are pending until approved. Admin status is assigned only on initial account creation; changing `ADMIN_EMAILS` does not silently promote an existing account.

Google documentation: https://developers.google.com/identity/protocols/oauth2/web-server

## Optional Supabase Auth

The server supports `AUTH_PROVIDER=supabase` using Google's OAuth provider through Supabase's PKCE flow. The default remains `google` when `AUTH_PROVIDER` is unset. No service-role key is needed.

**Verification status (2026-11-06, local, `http://localhost:4317`):** a real Supabase-backed Google sign-in was verified end to end. Admin sign-in linked to the existing admin account with entries preserved; anonymous requests to protected APIs returned 401; logout revoked the app session; a new account landed in pending approval; after approval it saw only its own entries and got 403 on the admin API; a conflicting booking was rejected; a blocked account was refused sign-in and its sessions were revoked. The app has since been deployed (see **Hosting**); that run did not cover a production HTTPS domain or real-device checks.

1. In the intended Supabase project, enable the Google provider and enter the existing Google OAuth client ID and secret privately in its provider settings.
2. Add `https://YOUR_PROJECT.supabase.co/auth/v1/callback` to the Google client's authorized redirect URIs. Keep the existing localhost callback for rollback.
3. In Supabase Auth URL Configuration, set Site URL to `http://localhost:4317` and allow `http://localhost:4317/auth/supabase/callback**` (the suffix accommodates a random state query). For production use the exact HTTPS app origin and same callback pattern; never allow arbitrary domains.
4. In private `.env`, set `SUPABASE_URL=https://YOUR_PROJECT.supabase.co`, `SUPABASE_PUBLISHABLE_KEY=sb_publishable_...`, and `AUTH_PROVIDER=supabase`. Preserve `ADMIN_EMAILS` and other settings. Restart this project's server only after configuration is ready.
5. Verify real Google login as admin and candidate, pending approval, blocked access, logout, and overlapping bookings. Switch back to `AUTH_PROVIDER=google` and restart to roll back.

Supabase verifies identity via its user endpoint. Google provider identity links existing Orbit accounts without matching by email, preserving entries and approvals. User-editable metadata never grants roles. Orbit issues its own 24-hour HttpOnly session; Supabase access and refresh tokens are not exposed to the browser or persisted. Logout revokes the Orbit session. Blocking/removing accounts in **Orbit's admin panel** immediately revokes app access; changing a user only in Supabase does not revoke an existing Orbit session.

Protected data routes remain server-enforced: anonymous requests get 401, pending/blocked candidates cannot access interview data, and admin endpoints require an approved admin. The HTML shell is public and contains no private records. Supabase Auth handles sign-in only. Interviews, roles, audit history and app sessions live in the PostgreSQL database described under **Database**, in tables the app creates itself (not in Supabase Auth's tables).

References: [Google provider setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow).

## Booking rules

- Times are displayed and entered in **IST (UTC+5:30)**, stored as UTC timestamps.
- Start and end times use 15-minute increments; the form accepts same-day intervals of up to 12 hours.
- Adjacent intervals are permitted: 10:00–11:00 does not conflict with 11:00–11:30.
- Capacity is counted in whole 30-minute slots: an interview occupies its start rounded down and its end rounded up to the half hour, so 11:00–11:45 blocks 11:00–12:00. The shared availability grid shows the same occupied slots. Slots cover the full day, 12:00 am to 11:30 pm IST (48 half-hour slots); the 11:30 pm slot ends at midnight, so durations there are limited by the end of the day.
- Any overlap counts toward the global capacity. Each candidate can have only one scheduled interview at a time even when global capacity is higher. The slot grids reflect both rules: with capacity 2, after candidate A books 10:00 am, A sees 10:00 am as **Booked** (A cannot hold two at once) while other candidates still see it **Available**; once two candidates hold it, everyone sees **Booked**. `GET /api/availability` adds a `mine` flag to each interval for the caller's own interviews only; it reveals nothing else about other candidates. An admin's grid marks only the admin's own interviews plus capacity; booking for a candidate who is already busy is still rejected by the server on save.
- All checks and mutations run inside PostgreSQL transactions that take an advisory lock, so concurrent bookings are serialised. Interval sweep counting measures maximum simultaneous use, rather than the total number of intersecting entries.
- Rescheduling is atomic; a rejected change leaves the original entry intact. Revision checks prevent stale edits from overwriting newer changes.
- Cancellation or removal frees capacity. Removal is recoverable by admins; restoration rechecks capacity and candidate approval.
- Lowering capacity preserves existing interviews and displays a conflict warning.
- **Add interview** (and the per-day add button) opens, on every screen size, one frosted-glass window with three steps: pick a date on the calendar, the window flips to that day's 30-minute slots (green available, red booked, grey past), and tapping a green slot flips it again to a compact booking form for that time (company, round, duration, notes; admins also choose the candidate). Duration chips are limited to the consecutive free slots, and server rejections (for example a slot taken meanwhile) show inside the window. On mobile, opening an interview (View interview and every interview card) uses the same window: edit company, round, status and notes, remove it (with confirmation), or tap **Change time** to pick a new date and slot (the interview's own slots count as free). On a laptop, viewing or editing an existing interview keeps the standard dialog. Laptops also have the inline "Find your space" slot grid (clicking a free slot flips that card to a booking form); it is hidden on mobile because the window replaces it. While any dialog is open the page behind is locked (no scroll leaking), and the glass window pins itself above the on-screen keyboard.
- Blocking prevents access but preserves interviews. Removing a candidate revokes access and soft-deletes their entries. Reapproving a removed candidate does not automatically restore interviews.
- Candidates see only their own entries. Shared availability exposes start/end intervals without names, companies, notes, or IDs.
- Rescheduling is recorded in the activity history; current interview statuses are Scheduled, Completed, and Cancelled.

## Look and feel

The whole interface uses a glass theme: a slowly drifting pastel gradient mesh behind frosted sidebar, header, bottom navigation, cards, dialogs and the sign-in panel. Panels, the hero card, dialogs, the glass window and the profile menu carry a shimmering blue light rim (an animated `--shine` angle on a masked conic-gradient ring, app blue with a white-blue highlight); the header, sidebar and summary tiles stay calm (static glass), and small tiles and controls get a static edge highlight. The mobile profile menu is rendered in the browser top layer (popover) so its blur works over the page behind it. Changing the date or week in the schedule updates only the schedule list and slot grid instead of re-rendering the whole page, so nothing jumps. Effects degrade gracefully: browsers without `backdrop-filter` or users who request reduced transparency get near-opaque surfaces, and `prefers-reduced-motion` stops the background drift, the rim shimmer and the flip animation. Animated blur is GPU-heavy on low-end phones; mobile uses a lighter blur radius.

## Glass date picker

The browser's native date popup (a different look on Windows, Android and iOS) is not used. The "Your schedule" date field and the Date field of the laptop edit dialog are buttons that open the app's own frosted calendar popup (the same calendar look as the Add interview window): month arrows, Monday-first grid, today ring, a blue selected day, a Today shortcut and past days disabled where a minimum applies. It is a Popover API element placed under the field (inside the dialog when opened from one, so the modal dialog does not block it), with Esc, outside click, arrow keys, PageUp/PageDown and Tab trapping. The edit dialog keeps a hidden `date` input, so the form still submits an ISO date. Start/End time fields are still the native time inputs.

## Booking confirmation and WhatsApp notice

After a new interview is saved (laptop "Find your space" card or the mobile glass window) the card/window flips to a success screen: an animated tick, a confetti burst and the booking details, closed with **Done** (`prefers-reduced-motion` users get the tick without the burst). The page behind is patched in place (hero, stats, day list, history and the slot grid) instead of being re-rendered, so nothing jumps. Editing an existing interview keeps the old toast.

Candidates also get a **Notify Chandu** button with the WhatsApp logo. It is a plain link to `https://wa.me/<number>?text=...` whose text lists, one per line, Name, Company, Round, Date, Time (IST), Duration and Notes; the candidate presses Send in WhatsApp (Orbit never sends anything itself). The admin's number comes from the `ADMIN_WHATSAPP` environment variable (digits with country code, for example `919876543210`; a bare 10-digit number gets `91` prefixed). It is exposed only to approved signed-in users in `/api/me` and `/api/bootstrap` as `adminWhatsapp`, never to signed-out or pending visitors, and it is not stored in the repository: set it in the host's secret settings. Without it the button opens WhatsApp's contact picker with the message ready. Admins booking on a candidate's behalf see the success screen without the button.

## My account

The profile menu (mobile avatar, or the sidebar profile on desktop) opens **My account**:

- **Edit name:** `PUT /api/me/profile`. Candidates and admins can rename themselves (1-100 characters); the change is recorded in the activity history.
- **Summary:** `GET /api/me/summary` returns role, status, member-since date and the account's own upcoming, completed and cancelled interview counts.
- **Download my data:** `GET /api/me/export?format=csv|json` returns only the signed-in user's account details and their own interviews, with times in IST. CSV cells that start with `=`, `+`, `-` or `@` are prefixed with a quote to prevent spreadsheet formula injection.
- **Sign out on all devices:** `POST /api/me/sessions/revoke` deletes every Orbit session for the user, including the current one.

All four require an approved signed-in user; the write endpoints also require the usual origin and CSRF checks.

## Database

Orbit uses PostgreSQL. The schema is in `db/schema.sql` and is applied automatically (idempotently) at startup. It enables Row Level Security with no policies on every table, so Supabase's public API cannot read them; only the server's direct connection can.

- **Production:** set `DATABASE_URL` to a PostgreSQL connection string, for example Supabase > Connect > Session pooler. Production refuses to start without it. The string contains the database password: keep it in the host's secret settings, never in the repo or chat.
- **Local development and demo:** leave `DATABASE_URL` empty. A file-based local Postgres (PGlite, a dev dependency) stores data under `data/`.
- **Tests:** run against in-memory PGlite. The real `pg` connection path is exercised only against a real server, so run a login and booking smoke test after the first deploy.

Back up with your database provider's tools. Backups and audit history contain personal information and need restricted access and an appropriate retention policy.

## Hosting

This is a persistent Node server, not a static website, so serverless platforms such as Vercel are not suitable as-is. Deploy on a host that runs a long-lived Node 24+ process behind HTTPS. Use a single instance.

### Render (free web service) with Supabase Postgres

`render.yaml` defines the service, and the app is live at https://orbit-interviews.onrender.com, redeploying on every push to `main`. A free Render service sleeps after a period of inactivity and wakes slowly on the next request; a free Supabase project pauses after a week of inactivity. Check both providers' current limits.

1. Create the Supabase Postgres connection string (Session pooler) and keep it private.
2. In Render, create a Blueprint or Web Service from this GitHub repo.
3. Set the secret variables in the Render dashboard: `DATABASE_URL`, `ADMIN_EMAILS`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `APP_ORIGIN` (the exact `https://` service URL, no trailing slash). `ADMIN_WHATSAPP` is optional (see **Booking confirmation and WhatsApp notice**). Render supplies `PORT`.
4. In Supabase Auth URL Configuration, set Site URL to that origin and allow `https://YOUR_DOMAIN/auth/supabase/callback**`.
5. Sign in as the admin and run the verification checklist below.

Behind a proxy, the per-IP rate limit (300 requests/minute) sees the proxy address, so it is effectively shared by all users. Cookies are Secure when the origin uses HTTPS.

## Verification

```powershell
npm.cmd test
```

The automated suite covers approval, role boundaries, candidate privacy, overlapping and adjacent intervals, capacity two, same-candidate conflicts, concurrent HTTP submissions, stale updates, atomic rescheduling, cancellation, restoration, capacity reductions, session revocation, CSRF/origin checks, and demo-route isolation.

Browser verification checklist:

- Test Safari on iOS and Chrome on Android at 360–430 px widths and desktop at 1280 px or wider.
- Sign in as candidate, add an interview, edit it, cancel it, and verify the freed slot.
- Switch to another candidate and attempt a conflicting booking.
- Test admin approval, blocking, capacity changes, name editing, removal and restoration.
- Check keyboard focus, native dialog focus trapping, date/time controls, scrolling with the mobile keyboard open, and reduced-motion settings.
- Run a real Google login round trip on the deployment domain.

The automated suite (49 tests) passes against PGlite. UI changes have been checked in desktop Chrome, with mobile widths emulated; checks on real iOS and Android devices are not recorded. The full Google sign-in round trip (via Supabase Auth) was verified locally on 2026-11-06; the checklist above has not been recorded as run on the deployed site.

## Files

- `server.mjs`: HTTP server, sessions, Google OAuth, API routing and local demo.
- `public/notify.js`: pure helpers for the WhatsApp message and link.
- `public/slots.js`: pure slot, calendar and duration helpers shared with the tests.
- `lib/store.mjs`: PostgreSQL access, transactions, permissions, capacity rules and audit history.
- `db/schema.sql`: database schema and Row Level Security.
- `public/`: dependency-free responsive interface, animations and manifest.
- `tests/`: database and HTTP integration tests using Node's built-in test runner.

The installable web manifest supplies a home-screen identity. Offline booking is intentionally unsupported because every booking must be checked against current server capacity.
