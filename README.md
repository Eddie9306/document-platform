# Folio

Folio is a local, interactive prototype of a B2B document-sharing workspace. The product name, cobalt identity, prices, and plan limits are working assumptions. Product scope and the proposed production architecture are in [the project context](docs/PROJECT_CONTEXT.md).

## Run with Docker Compose

From the repository root, generate a PostgreSQL password once if you are starting a fresh checkout. Compose reads the git-ignored `.env` file.

```sh
test -f .env || (umask 077 && printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env)
docker compose up --build -d --wait
```

Open [Folio](http://127.0.0.1:3000/). Docker installs the locked dependencies, type-checks the project, builds TypeScript and Tailwind, runs the tests, and starts NestJS and PostgreSQL. Run the same Compose command after editing the source to rebuild the app.

```sh
docker compose ps
docker compose logs -f app
docker compose exec db psql -U folio -d folio
docker compose down
```

Set `APP_PORT` or `POSTGRES_PORT` in `.env` to change the published ports. Both services bind to loopback on the host. Host database clients connect to `127.0.0.1:5433`, and Compose services can reach PostgreSQL at `db:5432`. The database and user are both named `folio`. The named volume preserves PostgreSQL data across container recreation. The app applies committed Prisma migrations on startup. The Compose password generated above is URL-safe. Compose enables HTTP cookies on loopback for local development. Use HTTPS and secure cookies when deploying elsewhere.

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

1. Register an account or log in, enter your personal workspace and open **Documents → Upload document**. Name the bundled sample and choose **Add sample PDF**.
2. Open **Create share link**, name the link, and set visitor email, a demo passphrase, expiration, or download preferences.
3. Copy the link and open it in another browser tab. Complete the access form and browse the three-page proposal.
4. Return to the document's **Analytics** tab. Open the visitor session to inspect observed pages and estimated active time.
5. Revoke the link and refresh the viewer. The unavailable screen appears, and subsequent PDF requests are rejected.

The seeded [public sample](http://127.0.0.1:3000/view/northline-preview) opens without a passphrase. Settings includes editable profile and workspace names, membership roles, demo invitations, and simulated plan selection.

## Implementation

One NestJS process renders EJS layouts for the workspace, authentication, and public document viewer. HTMX loads explorer results, dialogs and document tabs, and submits workspace mutations. Alpine manages conditional fields and local navigation. Tailwind builds the shared stylesheet. Inter, Lucide, Chart.js, PDF.js and browser libraries are served locally from installed packages.

The identity module validates registration and login with separate DTOs and renders form errors through an EJS exception filter. It imports the shared Prisma module, which owns the database client and disconnects it on shutdown.

Registration atomically creates the account, personal workspace, owner membership, and initial session. PostgreSQL stores password hashes (Argon2id) and session token digests. Sessions expire after seven days and logout revokes the current session. Every private workspace request resolves membership from the signed-in account. Email verification uses Resend. From **Log in → Forgot password?**, users can request a single-use link valid for 30 minutes. Resetting the password revokes all sessions for that account. Requests are limited to one email per account per minute. Delivery runs in the app process; if it restarts before sending, request another link.

Document metadata, share links, visitor analytics, invitations, and billing remain prototype data in a separate in-memory store for each workspace. Personal workspaces start empty. Restarting the app resets these simulated records while preserving accounts, memberships, workspace names, and login sessions. Every simulated upload uses the bundled original PDF.

Link rules are checked when serving content and downloads. Revocation affects future requests. Bytes already delivered to a browser can be retained. Analytics combine seeded examples with live demo sessions. Page views count distinct pages observed per session, completion is observed pages divided by three, and active time is a periodic estimate while the viewer is visible. The prototype has no durable viewer sessions, event deduplication, inactivity detection, document storage, payment processing or enforced subscription quotas.

## Checks

```sh
npm run lint
npm run build
npm test
```

Run `npm run lint` to check server and browser code, tests, scripts, CSS, JSON, YAML, Markdown, EJS template syntax, and strict TypeScript types. The NestJS rules check route parameters, duplicate decorators, and factory injection. Prettier remains available through `npm run format:check`.

Docker runs the same lint command during the build. To verify the Dockerfile and Compose configuration independently, run `docker build --check .` and `docker compose config --quiet`. Tests exercise document mutation, gated links, analytics, expiration, and revocation against the built demo service.


With the Compose stack running, run `npm run test:identity` to exercise real HTTP routes against an isolated PostgreSQL schema. The test creates two accounts, restarts its own NestJS process, checks session revocation and workspace access, and removes its test schema.
