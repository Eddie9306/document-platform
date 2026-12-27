# Folio

Folio is a local, interactive prototype of a B2B document-sharing workspace. The product name, cobalt identity, prices, and plan limits are working assumptions. Product scope and the proposed production architecture are in [the project context](docs/PROJECT_CONTEXT.md).

## Run with Docker Compose

From the repository root, generate a PostgreSQL password once if you are starting a fresh checkout. Compose reads the git-ignored `.env` file.

```sh
test -f .env || (umask 077 && printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env)
docker compose up --build -d --wait
```

Open [the demo workspace](http://127.0.0.1:3000/). Docker installs the locked dependencies, type-checks the project, builds TypeScript and Tailwind, runs the tests, and starts NestJS and PostgreSQL. Run the same Compose command after editing the source to rebuild the app.

```sh
docker compose ps
docker compose logs -f app
docker compose exec db psql -U folio -d folio
docker compose down
```

Set `APP_PORT` or `POSTGRES_PORT` in `.env` to change the published ports. Both services bind to loopback on the host. Host database clients connect to `127.0.0.1:5433`, and Compose services can reach PostgreSQL at `db:5432`. The database and user are both named `folio`. The named volume preserves PostgreSQL data across container recreation. The prototype still serves its workspace from memory until the identity and persistence milestone.

## Demonstrate sharing

1. Enter the workspace and open **Documents → Upload document**. Name the bundled sample and choose **Add sample PDF**.
2. Open **Create share link**, name the link, and set visitor email, a demo passphrase, expiration, or download preferences.
3. Copy the link and open it in another browser tab. Complete the access form and browse the three-page proposal.
4. Return to the document's **Analytics** tab. Open the visitor session to inspect observed pages and estimated active time.
5. Revoke the link and refresh the viewer. The unavailable screen appears, and subsequent PDF requests are rejected.

The seeded [public sample](http://127.0.0.1:3000/view/northline-preview) opens without a passphrase. Settings includes editable profile and workspace names, mock memberships, invitations, and plan selection.

## Implementation

One NestJS process renders EJS layouts for the workspace, authentication, and public document viewer. HTMX loads explorer results, dialogs and document tabs, and submits workspace mutations. Alpine manages conditional fields and local navigation. Tailwind builds the shared stylesheet. Inter, Lucide, Chart.js, PDF.js and browser libraries are served locally from installed packages.

The in-memory demo service owns document, link and analytics records. Restarting resets the shared workspace. Every upload uses the same bundled, original PDF. The upload action simulates a completed upload and returns a navigation response. No local files are collected. Workspace access assumes a demo owner. Account forms simulate transitions and discard credentials. Use invented visitor details and passphrases.

Link rules are checked when serving content and downloads. Revocation affects future requests. Bytes already delivered to a browser can be retained. Analytics combine seeded examples with live demo sessions. Page views count distinct pages observed per session, completion is observed pages divided by three, and active time is a periodic estimate while the viewer is visible. The prototype has no durable sessions, event deduplication, inactivity detection, persistent storage, email delivery, payment processing or enforced subscription quotas.

## Checks

```sh
npm run lint
npm run build
npm test
```

Run `npm run lint` to check server and browser code, tests, scripts, CSS, JSON, YAML, Markdown, EJS template syntax, and strict TypeScript types. The NestJS rules check route parameters, duplicate decorators, and factory injection. Prettier remains available through `npm run format:check`.

Docker runs the same lint command during the build. To verify the Dockerfile and Compose configuration independently, run `docker build --check .` and `docker compose config --quiet`. Tests exercise document mutation, gated links, analytics, expiration, and revocation against the built demo service.
