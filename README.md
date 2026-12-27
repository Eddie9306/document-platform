# Folio

Folio is a local, interactive prototype of a B2B document-sharing workspace. The product name, cobalt identity, prices, and plan limits are working assumptions. Product scope and the proposed production architecture are in [the project context](docs/PROJECT_CONTEXT.md).

## Run locally

Use Node.js 22 and npm. Run these commands from the repository root.

```sh
npm ci
npm run build
npm start
```

Open [the demo workspace](http://127.0.0.1:3000/). The server binds to loopback by default. Set `PORT` to change its port. Build again after changing TypeScript or CSS. EJS templates and browser scripts are served from the working tree.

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

The lint command checks TypeScript with strict compiler settings. Tests exercise document mutation, gated links, analytics, expiration, and revocation against the built demo service.
