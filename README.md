# Orbit Interviews

A mobile-first interview tracker for candidates and administrators. Candidates record interviews already arranged with companies; Orbit does not book or cancel interviews with those companies.

## Run locally

Requires Node.js 24 or later. No package installation or build step is needed.

```powershell
npm.cmd run demo
```

Open **http://localhost:4317**. Select **Explore candidate view**, **Admin view**, or **Approval screen**. Use **Switch demo account** to change roles. Demo mode binds only to loopback, uses fictional accounts, and stores data separately in `data/demo.sqlite`. It is forbidden when `NODE_ENV=production`.

The candidate dashboard, shared availability, interview creation/editing, cancellation, deletion, approvals, blocking, capacity controls, history, and restoration all use the real local API and database. Demo login is the only authentication shortcut and is absent from normal mode.

## Real Google sign-in

1. Copy `.env.example` to `.env`. Keep `.env` private and untracked.
2. In your Google Cloud project, configure the OAuth consent screen and create an OAuth client of type **Web application**.
3. Set its authorized redirect URI to `http://localhost:4317/auth/google/callback` for local use, or `https://YOUR_DOMAIN/auth/google/callback` for production.
4. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_ORIGIN`, and `ADMIN_EMAILS` in `.env` or the host's secret settings. `ADMIN_EMAILS` is a comma-separated list of verified Google email addresses that should become admins on first sign-in.
5. Run `npm.cmd start`. Normal mode uses `data/orbit.sqlite` and never enables demo login.

Do not put passwords or OAuth secrets in chat, source files, URLs, or client-side JavaScript. The client secret stays on the server. If Google consent is in testing mode, add your intended users as test users in Google Cloud. For wider access, complete Google's applicable publishing requirements.

Authentication uses a server-side authorization-code exchange, state bound to a short-lived HttpOnly cookie, PKCE, and Google's HTTPS userinfo endpoint. Only verified email profiles are accepted. Sessions are opaque, hashed in storage, expire after 24 hours, and are revoked when a user is blocked, rejected, or removed. New candidates are pending until approved. Admin status is assigned only on initial account creation; changing `ADMIN_EMAILS` does not silently promote an existing account.

Google documentation: https://developers.google.com/identity/protocols/oauth2/web-server

## Optional Supabase Auth

The server supports `AUTH_PROVIDER=supabase` using Google's OAuth provider through Supabase's PKCE flow. The default remains `google` when `AUTH_PROVIDER` is unset. No service-role key is needed.

**Verification status (2026-11-06, local, `http://localhost:4317`):** a real Supabase-backed Google sign-in was verified end to end. Admin sign-in linked to the existing admin account with entries preserved; anonymous requests to protected APIs returned 401; logout revoked the app session; a new account landed in pending approval; after approval it saw only its own entries and got 403 on the admin API; a conflicting booking was rejected; a blocked account was refused sign-in and its sessions were revoked. Not yet verified: a deployment on a production HTTPS domain, and mobile/browser-device checks.

1. In the intended Supabase project, enable the Google provider and enter the existing Google OAuth client ID and secret privately in its provider settings.
2. Add `https://YOUR_PROJECT.supabase.co/auth/v1/callback` to the Google client's authorized redirect URIs. Keep the existing localhost callback for rollback.
3. In Supabase Auth URL Configuration, set Site URL to `http://localhost:4317` and allow `http://localhost:4317/auth/supabase/callback**` (the suffix accommodates a random state query). For production use the exact HTTPS app origin and same callback pattern; never allow arbitrary domains.
4. In private `.env`, set `SUPABASE_URL=https://YOUR_PROJECT.supabase.co`, `SUPABASE_PUBLISHABLE_KEY=sb_publishable_...`, and `AUTH_PROVIDER=supabase`. Preserve `ADMIN_EMAILS` and other settings. Restart this project's server only after configuration is ready.
5. Verify real Google login as admin and candidate, pending approval, blocked access, logout, and overlapping bookings. Switch back to `AUTH_PROVIDER=google` and restart to roll back.

Supabase verifies identity via its user endpoint. Google provider identity links existing Orbit accounts without matching by email, preserving entries and approvals. User-editable metadata never grants roles. Orbit issues its own 24-hour HttpOnly session; Supabase access and refresh tokens are not exposed to the browser or persisted. Logout revokes the Orbit session. Blocking/removing accounts in **Orbit's admin panel** immediately revokes app access; changing a user only in Supabase does not revoke an existing Orbit session.

Protected data routes remain server-enforced: anonymous requests get 401, pending/blocked candidates cannot access interview data, and admin endpoints require an approved admin. The HTML shell is public and contains no private records. This integrates authentication only: interviews, roles, audit history and app sessions still use SQLite. Cloud database migration is a separate unfinished step. No Supabase tables or RLS policies are created by this integration.

References: [Google provider setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow).

## Booking rules

- Times are displayed and entered in **IST (UTC+5:30)**, stored as UTC timestamps.
- Start and end times use 15-minute increments; the form accepts same-day intervals of up to 12 hours.
- Adjacent intervals are permitted: 10:00–11:00 does not conflict with 11:00–11:30.
- Any overlap counts toward the global capacity. Each candidate can have only one scheduled interview at a time even when global capacity is higher.
- All checks and mutations run inside SQLite `BEGIN IMMEDIATE` transactions. Interval sweep counting measures maximum simultaneous use, rather than the total number of intersecting entries.
- Rescheduling is atomic; a rejected change leaves the original entry intact. Revision checks prevent stale edits from overwriting newer changes.
- Cancellation or removal frees capacity. Removal is recoverable by admins; restoration rechecks capacity and candidate approval.
- Lowering capacity preserves existing interviews and displays a conflict warning.
- Blocking prevents access but preserves interviews. Removing a candidate revokes access and soft-deletes their entries. Reapproving a removed candidate does not automatically restore interviews.
- Candidates see only their own entries. Shared availability exposes start/end intervals without names, companies, notes, or IDs.
- Rescheduling is recorded in the activity history; current interview statuses are Scheduled, Completed, and Cancelled.

## Hosting

This is a persistent Node server, not a static website. Deploy on a host with Node 24+, HTTPS, and a persistent local disk. It is not compatible as-is with static hosting, Cloudflare Workers, or ephemeral serverless filesystems.

Set:

```text
NODE_ENV=production
HOST=0.0.0.0
PORT=4317
APP_ORIGIN=https://YOUR_DOMAIN
DATA_DIR=/persistent/orbit-data
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
ADMIN_EMAILS=...
```

### Railway

`railway.json` sets the start command (`node server.mjs`) and a health check on `/api/me`. In Railway:

1. Create a project from this GitHub repo, and keep it at **one replica**.
2. Attach a **Volume** mounted at `/data`, and set `DATA_DIR=/data`.
3. Add the variables above in the service's Variables tab (never in the repo). Also set `AUTH_PROVIDER=supabase`, `SUPABASE_URL`, and `SUPABASE_PUBLISHABLE_KEY`. Railway supplies `PORT`; set `HOST=0.0.0.0`.
4. Generate a domain under Settings > Networking, set `APP_ORIGIN` to that exact `https://` origin, then redeploy.
5. In Supabase Auth URL Configuration, set Site URL to the origin and allow `https://YOUR_DOMAIN/auth/supabase/callback**`.

Behind a proxy, the per-IP rate limit (300 requests/minute) sees the proxy address, so it is effectively shared by all users.

Use `node server.mjs` behind the host's HTTPS proxy. `APP_ORIGIN` must exactly match the browser's scheme and hostname, without a trailing slash. Cookies are Secure when the origin uses HTTPS. Keep the database on local persistent storage; do not deploy independent replicas with separate databases. This first version targets a small organisation on one server.

Back up the database regularly using a SQLite-aware backup or a filesystem snapshot while the server is stopped. A live WAL database must not be backed up by copying only its main `.sqlite` file. Backups and audit history contain personal information and need restricted access and an appropriate retention policy.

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

At initial delivery, all 15 server tests passed. Visual/mobile-device verification remains unverified. The real Google sign-in round trip (via Supabase Auth) was verified locally on 2026-11-06; it has not been run on a deployment domain. No public deployment has been made.

## Files

- `server.mjs`: HTTP server, sessions, Google OAuth, API routing and local demo.
- `lib/store.mjs`: schema, transactions, permissions, capacity rules and audit history.
- `public/`: dependency-free responsive interface, animations and manifest.
- `tests/`: database and HTTP integration tests using Node's built-in test runner.

The installable web manifest supplies a home-screen identity. Offline booking is intentionally unsupported because every booking must be checked against current server capacity.
