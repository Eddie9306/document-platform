# Project instructions

This repository is a B2B Document Exchange Platform for sharing, requesting, tracking and organizing client documents through secure links across communication channels. Read `docs/PROJECT_CONTEXT.md` for the implementation baseline and roadmap, and revision 5 of `docs/MVP_SCOPE_UPDATE.md` for governing product scope and entitlements. Distinguish code present in the working tree from target capabilities and deployed features.

## Product decisions

- Make sharing one document and requesting one file possible without a room, folder, integration or team setup. Design for mobile browsers, progressive disclosure and external recipients without mandatory accounts. Verify the assigned recipient for confidential requests.
- A DocumentRequest belongs to a workspace, has one recipient and may reference a room through nullable `roomId`. The current code still requires a room. Preserve existing records and routes when migrating. Use one request workflow, a dedicated request link and request-scoped authorization even when a room links to it. Keep submissions private to the recipient and authorized staff.
- Archive suspends submissions and reminders for associated requests. Preserve OPEN quota and request state until explicit closure. Standalone requests remain available under their own access policy.
- Distribute the same link by clipboard, email, native share or user-initiated WhatsApp via `wa.me`. Use neutral prefilled text and clipboard fallback. WhatsApp is manual in the MVP: no API credentials, automation, inbox or delivery tracking. Use Resend for transactional email and bounded reminders.
- Keep the Free, Professional and Team workspace subscriptions, existing quotas and explicitly purchased internal seats on paid plans. Count all OPEN requests together and retained submissions in the existing document/storage limits. External recipients consume no seats. Use the catalog in `src/billing/plans.ts`; avoid channel-specific models, quotas or upload pipelines.

## Architecture
- NestJS modular monolith, EJS server-rendered views, HTMX for HTML fragments, Alpine.js for local UI state, Tailwind CSS. Use PDF.js and Chart.js where appropriate.
- No SPA, React, Vue, separate frontend deployment, microservices or generic workflow engine for the MVP.
- PostgreSQL with Prisma and private S3-compatible object storage (DigitalOcean Spaces). The deployment target is DigitalOcean App Platform with managed PostgreSQL. Use JSONB selectively for analytics metadata.
- Keep controllers thin, business logic in services, and persistence boundaries explicit. Avoid abstractions without immediate need.
- Workspace-scoped authorization on all private data and operations; never trust tenant IDs from the client. Validate public share link and session/access controls on every content request. Protect mutations against CSRF, validate file uploads, never expose secrets or private storage.
- Use English identifiers and default UI copy in English, with Spanish localization planned. Build reusable EJS partials and accessible responsive interfaces.
- Prefer full HTML responses for navigation, fragments for HTMX, and JSON only when needed by browser-side libraries or external integrations.
- Do not add new infrastructure (Redis, queues, additional databases) until justified.
- Do not claim that hiding a download button prevents copying. Analytics measures estimated active viewing, not verified reading.
- Preserve the editor’s formatting and organized imports when editing existing files. Use the project’s pinned Prettier version and run `npm run format:check` before finishing code changes.
- For code changes, inspect existing conventions and run applicable build, lint and tests. Document notable decisions and limitations.

## Delivery

Use the roadmap in `docs/PROJECT_CONTEXT.md` to implement one approved vertical slice at a time. Preserve the working identity, sharing, analytics, room and request flows. For request uploads, the working tree supports PDF; revision 5 targets PDF, JPEG and PNG with validated content and safe previews. Keep the existing internal Office-to-PDF path separate from request format policy. Prioritize mobile sharing and independent collection before optional integrations. Drive selected-file import depends on pilot demand. Billing provider integration, APIs/webhooks and automated messaging each require their own milestone.
