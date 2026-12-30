# Folio

Folio is a local, interactive prototype of a B2B document-sharing workspace. The product name, cobalt identity, prices, and plan limits are working assumptions. Product scope and architecture are in [the project context](docs/PROJECT_CONTEXT.md).

## Run with Docker Compose

From the repository root, generate a PostgreSQL password once if you are starting a fresh checkout. Compose reads the git-ignored `.env` file.

```sh
test -f .env || (umask 077 && printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env)
grep -q '^MFA_ENCRYPTION_KEY=' .env || (umask 077 && printf 'MFA_ENCRYPTION_KEY=%s\n' "$(openssl rand -hex 32)" >> .env)
docker compose up --build -d --wait
```

Open [Folio](http://127.0.0.1:3000/). Docker installs the locked dependencies, type-checks the project, builds TypeScript and Tailwind, runs the tests, and starts NestJS, PostgreSQL, MinIO and Gotenberg. Run the same Compose command after editing the source to rebuild the app.

```sh
docker compose ps
docker compose logs -f app
docker compose exec db psql -U folio -d folio
docker compose down
```

Set `APP_PORT` or `POSTGRES_PORT` in `.env` to change the published ports. Both services bind to loopback on the host. Host database clients connect to `127.0.0.1:5433`, and Compose services can reach PostgreSQL at `db:5432`. The database and user are both named `folio`. Named volumes preserve PostgreSQL records and document files across container recreation. The app applies committed Prisma migrations on startup. The Compose password generated above is URL-safe. Compose enables HTTP cookies on loopback for local development. Use HTTPS and secure cookies when deploying elsewhere.

## Account emails with Resend

Create a [sending API key](https://resend.com/api-keys) and add it to the local, git-ignored `.env`. Docker Compose passes the key to the app at runtime. Example values:

```dotenv
RESEND_API_KEY=your-sending-key
EMAIL_FROM=onboarding@resend.dev
PUBLIC_APP_URL=http://127.0.0.1:3000
```

Run `docker compose up -d --build --wait app` after changing the configuration. Register using the email address associated with your Resend account, or open **Settings → Send verification email** for an existing account. Open the message on the machine running Folio and confirm the link. Settings will show **Email verified**. To send to other recipients, [verify a sending domain](https://resend.com/domains) and set `EMAIL_FROM` to an address on that domain. See [Resend's test sender restrictions](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain).

Links use the configured public URL, expire after 24 hours, and are consumed by a confirmation POST. Resending replaces the previous link and is available once per minute. Changing the account email requires the current password and confirmation from the new inbox. Sign-in and password recovery use the current address until confirmation. Account access remains available during email setup or a delivery failure. For testing from a different device, configure a trusted HTTPS URL that reaches this app.

## Demonstrate sharing

1. Register an account or log in, enter your personal workspace and open **Documents → Upload document**. Select a PDF, Word (.doc or .docx), or PowerPoint (.ppt or .pptx) file within the workspace’s per-file limit. Wait for the preview and choose **Open preview**.
2. Open **Create share link**, name the link, and set visitor email, a passphrase, expiration, or download preferences.
3. Copy the link and open it in another browser tab. Complete the access form and browse the uploaded document.
4. Return to the document's **Analytics** tab. Open the visitor session to inspect observed pages and estimated active time.
5. Revoke the link and refresh the viewer. The unavailable screen appears, and subsequent PDF requests are rejected.

The seeded [public sample](http://127.0.0.1:3000/view/northline-preview) opens without a passphrase. Settings includes editable profile and workspace names, membership roles, email invitations, and read-only workspace usage and regular monthly pricing.

## Implementation

One NestJS process renders EJS layouts for the workspace, authentication, and public document viewer. HTMX loads explorer results, dialogs and document tabs, and submits workspace mutations. Alpine manages conditional fields and local navigation. Tailwind builds the shared stylesheet. Inter, Lucide, Chart.js, PDF.js and browser libraries are served locally from installed packages.

The identity module validates registration and login with separate DTOs and renders form errors through an EJS exception filter. It imports the shared Prisma module, which owns the database client and disconnects it on shutdown.

Registration atomically creates the account, personal workspace, owner membership, and initial session. PostgreSQL stores password hashes (Argon2id) and session token digests. Sessions expire after seven days and logout revokes the current session. Every private workspace request resolves membership from the signed-in account. Email verification uses Resend. From **Log in → Forgot password?**, users can request a single-use link valid for 30 minutes. Resetting the password revokes all sessions for that account. Requests are limited to one email per account per minute. Delivery runs in the app process; if it restarts before sending, request another link.

Documents and folders persist in PostgreSQL. A five-minute signed POST uploads the original to a private S3 staging key. NestJS seals the uploaded bytes under a separate key and processes one preview at a time per app instance. PostgreSQL leases allow unfinished conversions to resume after a restart. PDFs are inspected with Poppler; Office files are checked for their expected document structure and converted to static PDFs with internal Gotenberg/LibreOffice. Encrypted files, previews over 50 MiB, and documents over 1,000 pages are unsupported. Fonts can affect Office layout. Failed previews can be retried from the document detail page. Expired staged uploads and deleted document objects are cleaned up in the background.

Compose starts MinIO on loopback port 9000 and an isolated converter with no published port. Configure `STORAGE_PORT` if needed. Production uses a private Spaces bucket; configure `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT` (browser-reachable), `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` and the internal `GOTENBERG_URL`. Provision the bucket separately, enable browser POST CORS for the Folio origin, and leave `S3_CREATE_BUCKET` unset. Restrict converter network access.

Share links, visitor access grants and viewer session identifiers persist in PostgreSQL. The link token is stored so workspace members can copy the URL again. Passphrases are hashed with Argon2id. A visitor receives a link-scoped cookie with a 24-hour lifetime; PostgreSQL stores its digest. Editing a link requires visitors to obtain a new grant. Revoking a link or deleting its document blocks access immediately. An expiration date includes the full UTC calendar day. Share links can be open, collect a self-reported email, or restrict access to up to 50 authorized addresses on every plan. Restricted recipients confirm a single-use Resend link within 15 minutes. Opening the email link shows a confirmation form; submitting it grants access in that browser without an account or workspace seat. Session details distinguish verified addresses from self-reported ones. Changing access settings invalidates earlier grants and pending verification emails. Verified owners can invite members and admins. Verified admins can invite members. Settings → Members supports sending and canceling pending invitations. Resend delivers a single-use link valid for seven days. The recipient signs in or registers with the invited address, verifies it, and accepts. Memberships and pending invitations persist in PostgreSQL. Use the sidebar workspace menu to switch between memberships. Pending invitations reserve no seats. Acceptance checks the current internal seat capacity under a workspace lock.

Link rules are checked when serving content and downloads. Revocation affects future requests. Bytes already delivered to a browser can be retained. Workspace reports use PostgreSQL records. A viewing session begins after PDF.js renders a page in a visible, focused public tab. Page views count distinct pages per session. Completion averages each session’s observed pages divided by its saved document page count. Estimated active time pauses after 60 seconds without interaction or when the tab is hidden or loses focus. The viewer retries small batches with stable IDs; the server caps intervals at 15 seconds and counts overlapping milliseconds once per session. A permitted download counts when delivery is initiated. Private previews and the seeded sample are excluded from workspace reporting.

Free shows 30 days of aggregate analytics. Professional and Team support 7-, 30-, 90- and 365-day reports and individual session details within the rolling history window. Historical sessions survive access expiration and document deletion. Migration preserves existing session starts where still available; historic page times and downloads from the prototype cannot be reconstructed. No additional IP or device identifiers are collected. A best-effort Resend notice goes to the document uploader’s verified address, while they remain a workspace member, at most once per document per UTC day. If delivery fails, a later open can retry. Notifications run in the app process; a process interruption can cause a missed notice. Payment processing remains deferred.

## Checks

```sh
npm run lint
npm run build
npm test
```

Run `npm run lint` to check server and browser code, tests, scripts, CSS, JSON, YAML, Markdown, EJS template syntax, and strict TypeScript types. The NestJS rules check route parameters, duplicate decorators, and factory injection. Prettier remains available through `npm run format:check`.

Docker runs the same lint command during the build. To verify the Dockerfile and Compose configuration independently, run `docker build --check .` and `docker compose config --quiet`. Tests exercise document mutation, gated links, analytics, expiration, and revocation against the built demo service.


With the Compose stack running, run `npm run test:identity` to exercise real HTTP routes against an isolated PostgreSQL schema. The test creates two accounts, uploads all five supported formats, checks conversion and workspace access, restarts its NestJS process, and removes its isolated schema and bucket.

## Workspace capacity

| Plan | Documents | Original storage | Per file | Internal seats | Monthly base (USD) | Monthly extra seat (USD) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Free | 50 | 1 GiB | 25 MiB | 1 | $0 | — |
| Professional | 250 | 20 GiB | 50 MiB | 2 | $29 | $10 |
| Team | 1,000 | 50 GiB | 100 MiB | 5 | $59 | $8 |

New and migrated workspaces default to Free. For local fixtures, assign a workspace’s `plan` and `additionalSeats` with Prisma on the server. Regular monthly totals use allocated extra seats even when vacant. Storage is included. Settings → Billing shows current usage to owners and admins.

An upload reserves one document and its declared bytes under a PostgreSQL workspace lock. Signed forms enforce the exact size for five minutes. Reservations expire ten minutes after creation. Expired or deleted rows stop using document slots; their bytes remain charged until the worker removes the object prefix and purges the row. Failed previews retain an original for retry and count until deleted and purged. Sharing existing documents uses no additional capacity. Existing authorized content and memberships survive a downgrade. Limits apply to new reservations and membership grants.

### Workspace audit log

Owners and admins can open **Settings → Audit log** on every plan. Each successful share link creation, edit or revocation records a UTC timestamp, the acting user ID and the internal document and link IDs in the same transaction as the change. Edits record which categories changed. The log uses current names for display and preserves target IDs after deletion. Recording starts with this migration. Historical changes are not reconstructed. The viewer analytics window does not limit audit history; a production retention policy remains pending.

Team access events include invitation creation, cancellation, failed delivery and acceptance, member role changes and removal. Invitation events use a stable internal invitation ID. Changes to a member record use the internal user ID and show the previous and new role when applicable. Addresses and invitation credentials are excluded.

### Account two-step verification

On any plan, open **Settings → Security**, enter your current password and scan the QR code in a TOTP authenticator (or enter the setup key manually). Enter its six-digit code within ten minutes to activate MFA. Save the eight single-use recovery codes shown once. Enrollment and disabling MFA sign out other sessions. Enrolling binds the setup to the current session. A used authenticator code cannot be reused; wait for the next code before logging in again.

For enrolled accounts the password opens a five-minute challenge. Enter an authenticator code or a saved recovery code to start the session. Five failed attempts exhaust the challenge window. MFA applies across the account’s workspaces; public document access uses the independent viewer flow. Password recovery invalidates open challenges and preserves MFA. To disable MFA, supply the current password and a fresh authenticator code or an unused recovery code.

Settings → Security shows the latest 20 MFA events for the signed-in account across its workspaces, newest first in UTC. History starts when the audit migration is deployed. Enabling MFA, disabling MFA and successfully using a recovery code each record an event in the same transaction as the action.

Provision a stable, random 32-byte key (64 hex characters) in `MFA_ENCRYPTION_KEY` for each deployment. Compose reads it from the ignored local `.env`. Back up the production key separately from PostgreSQL. Replacing it requires migrating existing encrypted seeds; generating a new key on restart would break enrolled authenticators. Keep the server clock synchronized. Account recovery without either the authenticator or a saved recovery code requires a separately defined support policy.

## Private client rooms

Open **Rooms → Create room**, enter the client or project name and select **Create room**. In the room, choose a workspace document and select **Add document**. Owners and admins can create a room, attach ready documents and remove them. Members can view the workspace's rooms. A room references the existing PDF preview, including previews generated from supported Office documents. Free, Professional and Team allow 1, 5 and 25 active rooms respectively.

A verified owner or admin can send an invitation from **People → Invite recipients** using the configured Resend sender. The recipient opens the email and confirms the single-use link within 15 minutes. Their room-scoped session lasts 24 hours. The email also contains a stable room URL. Returning recipients can request a new verification email from that page. The verification prompt gives the same response for every valid address. Owners and admins can use the **Settings** tab to set an optional last day of recipient access, inclusive in UTC. The deadline applies to existing sessions and pending email links. Revoking a recipient or archiving the room blocks subsequent content requests. Archiving also frees a room slot and keeps the original documents in the workspace.

### Standalone PDF requests

From **Overview → Request documents**, an owner or admin can enter a recipient email, request title and checklist. **Open request** publishes a dedicated link and requires a verified sender. Copy the link or share it through WhatsApp or the device share sheet. Resend sends an opening notice when configured. The recipient verifies the assigned email without creating an account, submits a PDF and can return to the same link for corrections. Verification links are single use and expire in 15 minutes. The request-specific browser session lasts 24 hours. Open the request again from the dashboard to review or cancel it.

### Room document requests

In **Rooms → Requests**, an owner or admin chooses an invited recipient, enters one PDF requirement per line (up to 20), and optionally sets a UTC due date. Save a draft or open the request. Only open requests count against the workspace limit (Free 3, Professional 20, Team 50). The due date is a reminder date, so late submissions can still be accepted while access remains active.

A verified recipient opens **Requests** in the client room, submits one PDF per item and can replace a submission after a correction request or failed validation. Owners and admins can review the PDF, approve it or leave a correction note. Approving all items completes the request. Copies submitted for review stay out of the document library and shared room contents. Retained versions count toward document and storage quotas. Canceling a request or revoking its room recipient closes outstanding work. Archiving suspends room-associated access and reminders while preserving open request capacity usage. A new invitation does not restore requests assigned to a revoked grant.

With Resend configured, the app checks PostgreSQL every minute for open requests to announce. It attempts one opening email and at most one reminder on or after the due date while files are outstanding, starting the UTC day after the opening notice. A notification is claimed before delivery to avoid duplicates across instances; failed delivery does not change the request, and is not automatically retried.

### Share a document link

From **Overview → Share a document**, upload a file or choose a ready document, then create a link with the desired access policy. Use **Links → Share** to distribute an existing active link. Copy the URL, open WhatsApp with a neutral message, use the device share sheet where available, or send the link by email through Resend from a verified account. Restricted email sends must target an address on the link’s allowlist. The recipient gets the same viewer URL and verification checks on every channel. Configure `PUBLIC_APP_URL` with an HTTPS origin reachable by recipients when testing across devices; a loopback URL only works on its own device.
