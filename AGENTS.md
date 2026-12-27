# Project instructions

This repository is a B2B document-sharing and analytics SaaS, evolving toward document operations. Read `docs/PROJECT_CONTEXT.md` before planning or changing product behavior. Revision 4 of `docs/MVP_SCOPE_UPDATE.md` governs product scope, hybrid pricing and entitlements. Lightweight private Client Rooms and Document Requests are planned MVP features. Preserve the architecture in the project context; distinguish proposed features from implemented features.

## Architecture
- NestJS modular monolith, EJS server-rendered views, HTMX for HTML fragments, Alpine.js for local UI state, Tailwind CSS. Use PDF.js and Chart.js where appropriate.
- No SPA, React, Vue, separate frontend deployment, microservices or generic workflow engine for the MVP.
- PostgreSQL with Prisma; private S3-compatible object storage (DigitalOcean Spaces). Use JSONB selectively for analytics metadata.
- Keep controllers thin, business logic in services, and persistence boundaries explicit. Avoid abstractions without immediate need.
- Workspace-scoped authorization on all private data and operations; never trust tenant IDs from the client. Validate public share link and session/access controls on every content request. Protect mutations against CSRF, validate file uploads, never expose secrets or private storage.
- Use English identifiers and default UI copy in English, with Spanish localization planned. Build reusable EJS partials and accessible responsive interfaces.
- Prefer full HTML responses for navigation, fragments for HTMX, and JSON only when needed by browser-side libraries or external integrations.
- Do not add new infrastructure (Redis, queues, additional databases) until justified.
- Do not claim that hiding a download button prevents copying. Analytics measures estimated active viewing, not verified reading.
- Preserve the editor’s formatting and organized imports when editing existing files. Use the project’s pinned Prettier version and run `npm run format:check` before finishing code changes.
- For code changes, inspect existing conventions and run applicable build, lint and tests. Document notable decisions and limitations.

## Initial implementation
First create a navigable, original visual prototype with realistic mock data and the agreed page routes. No real authentication, billing, persistence or object storage in that prototype. Keep the EJS templates reusable in production. Then implement one vertical slice at a time, according to the roadmap in the context document. Do not silently expand scope.
