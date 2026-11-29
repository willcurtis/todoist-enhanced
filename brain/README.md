# The Tech Shed Brain — initial deployment

Brain adds private, invite-only Markdown notes to the existing Todoist client. The
GitHub Pages build remains unchanged unless `VITE_BRAIN=1` is set. Production is
`https://brain.thetechshed.dev/`, served by Docker Compose on the `techshed-brain`
Nanode (London 2, 1 GB RAM). Build images on a workstation or CI, not on the VM.

## Build and deploy

```sh
npm ci
PUBLIC_URL=https://brain.thetechshed.dev/ VITE_BRAIN=1 npm run build
docker build --platform linux/amd64 -f brain/deploy/Dockerfile.web -t techshed-brain-web:formatting-fix .
docker build --platform linux/amd64 -t techshed-brain-api:initial brain/server
```

Copy the images to the VM with `docker save` / `docker load`, and copy
`brain/compose.yaml` to `/opt/brain/compose.yaml`. Generate `/opt/brain/.env`
with a random hex `DB_PASSWORD` (mode 600); never put it in Git. Run
`docker compose up -d` from `/opt/brain`. Only HTTPS is published. The existing
cloud firewall permits TCP 22 and 443; Caddy uses TLS-ALPN certificate validation.
There is no port 80 redirect with this firewall. The `.dev` domain requires HTTPS.

The API's PostgreSQL connection pool is limited to five. Memory limits are
96 MB for Caddy, 256 MB for Node and 256 MB for PostgreSQL. The host has swap.
This is a small initial deployment, not a high availability service. Monitor RAM,
disk and response time as users join. Container logs rotate automatically.

## Accounts

Create the first invite over SSH (prints a single-use secret; share privately):

```sh
cd /opt/brain
docker compose exec -T api node invite.mjs person@example.com --admin
```

The recipient visits the site, expands **Have an invitation?**, and chooses their
own password. Invitations expire after seven days. Administrators can generate
member invitations in the Notes screen. No invitation emails are sent. Public
sign-up is disabled. Password reset and full account-management UI are not yet
implemented; an operator must handle recovery. The application never stores raw
passwords or raw session tokens in PostgreSQL. Sessions expire after 30 days.

Each Brain account connects Todoist separately through the Tasks tab. Changing
Brain users disconnects the previous browser Todoist session before mounting the
app. Other tabs reload when the local account changes, and API writes explicitly
check the expected account ID against the authenticated session. Notes caches are
partitioned by Brain user. Browser caches are not encrypted at rest; use a trusted
OS account/browser profile. Existing Todoist tokens remain on the user's device.

## Notes and sync

- Title, Markdown body, tags, local full-text filtering, Markdown export, trash and restore.
- Local IndexedDB save, online upload after a 2.5-second editing pause, manual sync,
  and refresh on focus/reconnection (minimum 30 seconds between these triggers).
- Concurrent edits create a separate conflict copy. Both bodies are retained;
  users resolve conflicts manually. Server-side updates use revision checks and
  mutation IDs, so retrying the same upload does not apply it twice.
- The last 30 server revisions are retained internally. A history browsing UI is
  not yet included. Trash entries continue to sync; there is no permanent-delete UI.
- Up to 5,000 notes including trash per account; 200,000 characters per note body.
- Note-to-task creation requires connectivity and a connected Todoist account.
  Checklist entries can populate the task form. Task title, project, date and
  priority are configurable. A source-note link is sent to Todoist.
- Before task creation the server reserves the note/title pair. A retry or second
  device cannot submit it again. If the Todoist result is uncertain, inspect Tasks;
  an operator may need to reconcile the reserved action. Brain deliberately does
  not automatically resubmit it. Provisional task IDs link to the Tasks view.
- No attachments, shared notebooks, real-time collaborative editing, or scheduled
  background sync while the browser is closed in this first version.

## Automatic network-work review

Notes synchronization is single-flight within a tab and serialized across tabs by
Web Locks. Each pass uploads at most 100 dirty notes and reads at most 50 pages of
100 notes. There is no polling interval, history scan, recursive pagination or
unlimited retry loop. Initial mount, a quiet editing period, manual refresh,
window focus and connectivity restoration are the only triggers. Timers and
listeners are removed on unmount. Fetches time out after 15 seconds. HTTP 429/503
Retry-After prevents additional fetches during the requested pause. A failed sync
retains the local dirty queue and does not schedule another retry by itself.
Concurrent typing is preserved when an older upload completes. The API limits
request and authentication rates and applies statement/connection timeouts.

## Backups and recovery

`deploy/backup.sh` makes transaction-consistent PostgreSQL custom-format dumps.
`brain-backup.timer` schedules them nightly; the VM retains 14 days. Backups on
the same disk are not disaster recovery. A separate off-server backup destination
and automated encrypted upload still need configuration. The initial deployment
also copies a dump to the operator's local machine and tests restoring it into a
separate disposable database. Provider backups are not enabled automatically.

Restore with `pg_restore` into a fresh database; do not run a destructive restore
against the live database without a maintenance plan. Preserve the `.env` secret
and Caddy data when moving hosts. Keep previous image tags before deployments and
back up the database before schema changes. Do not use `docker compose down -v`.

## Validation

API integration tests run against a disposable PostgreSQL database:

```sh
npm ci --prefix brain/server
TEST_DATABASE_URL=postgres://user:password@localhost:5432/brain_test npm test --prefix brain/server
npm exec vitest run src/brain/client.test.ts
npm run typecheck
npm run lint
```

Tests cover private-account isolation, CSRF, invite reuse, logout, duplicate
uploads, revision conflicts, tombstones, admin permissions, task reservations,
concurrent typing, conflict copies and Retry-After. Browser checks cover sign-up,
Markdown, tags, two independent devices, offline editing and mobile layout.
A real Todoist task write is not performed by deployment verification.
