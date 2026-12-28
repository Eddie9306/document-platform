# Document Sharing & Analytics — Product and technical context
Product scope and entitlements follow [revision 4](MVP_SCOPE_UPDATE.md). Product name not yet decided.

## 1. Business and vision
This is a separate side project from Cyclomatik, intended to be maintainable by one developer alongside a full-time job. Goal: build a self-service subscription SaaS that can be sold internationally from Colombia, initially in English and Spanish, with the US market and Latin American customers as potential audiences. Do not assume demand or pricing has been validated.

Inspiration: Papermark and DocSend (secure document sharing and analytics), Content Snare (document collection), AirSlate (document workflows). Regional adjacent references: Proposeful, Go.Sincsia, Siigo, Deallink. These are references for functionality, not designs to reproduce. No conclusion of absence of competition or confirmed market gap.

Positioning: share, collect and manage client documents in one secure workspace. Initial audiences are agencies, software development companies and consultants. Secure sharing and analytics are implemented. Lightweight private Client Rooms support sharing existing document previews with verified email recipients. Room-scoped requests, checklists, submission review and bounded reminders are planned MVP milestones. Generic workflow automation, signatures and AI are outside the MVP.

## 2. MVP scope
- Register/login, email verification, password recovery; initial personal workspace and owner membership.
- Workspace membership and roles (OWNER, ADMIN, MEMBER); invitations can follow initial single-user flow.
- Private PDF, Word (DOC/DOCX) and PowerPoint (PPT/PPTX) upload, list/search, folders, move/rename/delete; no document replacement/versioning initially.
- Multiple share links per document, optional password, email collection, expiration, revocation, download preference.
- Mobile-responsive public PDF viewer, page navigation, zoom, full screen, access verification.
- Analytics by document, link and session: opens, page views, approximate active page time, completion, initiated downloads.
- Email notification of document opening (avoid duplicate spam).
- Persistent workspace plan and capacity. Free includes 50 documents, 1 GiB, 25 MiB per file and one seat. Professional includes 250 documents, 20 GiB, 50 MiB per file and two seats. Team includes 1,000 documents, 50 GiB, 100 MiB per file and five seats.
- Regular monthly base prices are USD 0/29/59. Allocated additional seats cost USD 10 on Professional or USD 8 on Team. They increase membership capacity only. All internal roles count; pending invitations and external recipients do not. Introductory prices are proposals. No checkout or automatic plan changes.
- Active room and planned open request capacities are 1/3, 5/20 and 25/50 respectively. Rooms reference stored documents. Future retained submissions use the existing upload quota. Room integration tests cover reference reuse, tenant isolation, revocation and concurrent quota enforcement. Test request resubmission before shipping requests.
- Free offers 30 days of aggregate analytics. Paid plans offer 365 days with period filters and session detail. The catalog also records future branding capabilities. Security controls are independent of plan.

Out of scope: general-purpose file synchronization, sharing folders, other file formats, real-time collaboration, document editor, custom workflow builder, AI, microservices.

## 3. Stack and architectural decisions
NestJS (Express, unless a concrete reason to use another adapter) + EJS views + HTMX + Alpine.js + Tailwind CSS + TypeScript. One monolith, repository, deployment and application domain. PostgreSQL + Prisma. Local development runs the NestJS app and PostgreSQL together in Docker Compose. DigitalOcean App Platform and private DigitalOcean Spaces (S3 compatible). PDF.js for viewer; Chart.js for charts; Resend or equivalent transactional email provider; subscription provider to be chosen. Cookie-based sessions, persistent production session store; no in-memory production sessions. Add Redis/BullMQ only if async volume or operational needs justify them. Avoid SPA, React/Vue, separate API service, CQRS, event sourcing, Kubernetes. PostgreSQL with JSONB for flexible analytics event metadata; ClickHouse only if proven analytics bottleneck.

Feature modules own their HTTP controllers. Identity handles account routes, workspace handles overview and membership settings, documents handles uploads and folders, sharing handles workspace link management and the public viewer, analytics handles reports, and billing handles plan settings. Notifications and storage are supporting capabilities. Controllers handle HTTP, services own business logic, Prisma handles persistence. Keep shared infrastructure in infrastructure/; views and static assets in views/ and public/. Favor simple modular boundaries over strict Clean Architecture ceremony per entity.

## 4. Domain model
Fields below are conceptual snake_case database fields; use consistent TypeScript/Prisma conventions. IDs UUID; timestamps UTC.

| Entity | Fields |
|---|---|
| User | id, email(unique), first_name, last_name, password_hash, email_verified_at?, created_at, updated_at |
| Workspace | id, name, slug(unique), logo_key?, created_at, updated_at |
| Membership | id, workspace_id, user_id, role, created_at; unique(workspace_id,user_id) |
| Invitation | id, workspace_id, invited_by, email, role, token_hash, expires_at, accepted_at?, created_at |
| Folder | id, workspace_id, parent_id?, name, created_by, created_at, updated_at |
| Document | id, workspace_id, folder_id?, uploaded_by, name, original_filename, storage_key, mime_type, size_bytes, page_count?, status, created_at, updated_at, deleted_at? |
| ShareLink | id, workspace_id, document_id, created_by, token (high-entropy secret; settle secure storage strategy), name, password_hash?, require_email, allow_download, expires_at?, revoked_at?, created_at, updated_at |
| VisitorSession | id, workspace_id, share_link_id, visitor_email?, country_code?, user_agent?, started_at, last_activity_at, ended_at? |
| AnalyticsEvent | id, workspace_id, session_id, type, page_number?, duration_ms?, metadata JSONB?, occurred_at, received_at |
| Subscription | id, workspace_id, plan, status, provider_customer_id?, provider_subscription_id?, current_period_end?, created_at, updated_at |

Relationships: User N:M Workspace through Membership. Workspace 1:N Folder, Document, ShareLink and analytics records; workspace 1:1 current subscription. Folder 1:N child folders/documents; Document 1:N ShareLink; ShareLink 1:N VisitorSession; VisitorSession 1:N AnalyticsEvent. Enforce tenant-consistent foreign keys and lookups, no folder cycles. Roles scoped per workspace, not global. Protect last owner. Document statuses UPLOADING, PROCESSING, READY, FAILED. Event types DOCUMENT_OPENED, PAGE_VIEWED, PAGE_TIME_RECORDED, DOCUMENT_DOWNLOADED. Plan codes FREE, PRO and TEAM. Current subscription state is stored directly on Workspace (plan and allocated additionalSeats). Provider fields are future design. Technical records: auth sessions, reset/verification tokens, event deduplication IDs and billing webhook idempotency as needed. Exact constraints and delete behavior must be settled during implementation.

## 5. User experience and screens
Three active prototype layouts: auth, private app, public viewer. Sidebar: Overview, Documents, Links, Analytics, Settings.

- Public marketing and pricing pages are deferred. The root URL resolves the signed-in account’s workspace or redirects to login.
- Auth: Login, Register, Forgot Password, Reset Password, Verify Email.
- Overview: document/view/active-link counts, graph, recent activity, popular documents.
- Documents: folder navigation/breadcrumbs, table, search, filters, pagination, upload, new folder, rename/move/delete.
- Document Details: metadata, create link, tabs for Links / Analytics / Activity.
- Links: list links across documents, statuses, copy link, edit/revoke.
- Create/Edit Share Link modal: friendly name, request email, password, expiration, allow downloads. Alpine controls conditional fields; HTMX submits.
- Access Verification: email/password as required; open access, self-reported email capture, or a verified recipient allowlist; optional passphrases apply to every mode.
- Public Viewer: PDF pages, zoom, navigation, mobile, full screen, download only when permitted by product, active view tracking.
- Link Unavailable: generic expired/revoked/deleted error, avoid leaking information.
- Analytics: period filters, summary, document comparisons, recent sessions, session detail with per-page time.
- Settings: general/profile, members/invitations, billing/limits.
Design: original professional minimal B2B application, Inter, neutral colors, one accent, Lucide, clean tables, accessible responsive interactions, loading/empty/error/success states. References for visual quality: Linear, Stripe, Notion; not exact copies.

## 6. HTTP routes
Private prefix P = /app/:workspaceId. All authenticated routes enforce membership/role. Page = full EJS, Partial = HTML for HTMX, JSON for programmatic client.

Public/auth:
GET / (redirect to authorized workspace or login)
GET /login, /register, /forgot-password, /reset-password, /verify-email (pages or redirect)
POST /login, /register, /logout, /forgot-password, /reset-password (redirect or validation partial)
GET /app (redirect to authorized workspace)
GET P (overview)

Documents:
GET P/documents (page/partial; q, folderId, page filters)
GET P/documents/:id (page)
POST P/documents/uploads (JSON signed upload URL + pending record)
POST P/documents/:id/complete (validate upload, partial/JSON)
PATCH, DELETE P/documents/:id (partial)
POST P/folders (partial)
PATCH, DELETE P/folders/:id (partial)

Sharing:
GET P/links (page/partial)
GET P/documents/:id/links (partial)
POST P/documents/:id/links (partial)
GET P/links/:id/edit (partial)
PATCH P/links/:id (partial)
POST P/links/:id/revoke (partial)
GET P/links/:id/analytics (page/partial)

Public viewer:
GET /view/:token (access form or viewer)
POST /view/:token/access (check access details; restricted links send email confirmation)
GET /view/:token/access/verify (review confirmation)
POST /view/:token/access/verify (consume confirmation, issue scoped viewer grant)
POST /view/:token/sessions (start active viewing session, JSON)
GET /view/:token/content (authorized content)
POST /view/:token/events (batch validated events, JSON/204)
GET /view/:token/download (authorized file; track initiated download)

Analytics:
GET P/analytics (page)
GET P/analytics/summary, /activity (partials)
GET P/analytics/chart (JSON)
GET P/documents/:id/analytics, /activity (partials)
GET P/analytics/sessions/:id (page/partial)

Settings:
GET, PATCH P/settings (page/partial)
GET P/settings/members (page)
POST P/invitations (partial)
PATCH, DELETE P/members/:id (partial)
GET P/settings/billing (page)
Future only: checkout and portal routes after provider selection.
Future only: signed, idempotent billing webhooks.
GET /invitation?token=... (review) and POST /invitation (accept).

Use HTMX request header to choose a full page or partial where appropriate; vary caches by HX-Request (private content no shared caching), preserve browser navigation/history, handle validation and redirects correctly. No general-purpose duplicate REST API. Use JSON for direct uploads, charts, analytics event ingestion and external integrations.

## 7. Security, storage, analytics
- Store only metadata in Postgres, binaries in private S3. Use server-authorized short-lived signed uploads with a unique storage key; after completion verify size, actual format, limits, ownership; safely parse/scan untrusted PDFs before READY.
- Public links have high-entropy secret tokens; do not leak tokens into logs/analytics/referrers. Hash passwords securely; decide secure token storage that supports copy links. Rate-limit access attempts; use scoped visitor-session credentials and recheck authorization/expiry/revocation for content requests.
- Use secure HttpOnly cookie sessions, SameSite and appropriate CSRF protection; no in-memory sessions in production. Separate anonymous viewer and authenticated app authorization. Protect against XSS and unsafe EJS output; CSP compatible with libraries. Validate all inputs.
- Direct signed uploads may need narrowly configured S3 CORS, although same-origin app/API do not.
- Hiding the download button is not DRM: if raw PDF delivered to PDF.js, user can still obtain bytes. Avoid guarantees of preventing copying. More restrictive rendering can be explored later, with tradeoffs.
- Start visitor session on actual viewer activity rather than GET alone (bots/link previews). Record page visibility while active, periodic batched heartbeats, cap implausible duration, use idempotency IDs and server-side validation. Deduplicate events and avoid counting overlapping visible pages twice in total session time. Completion = distinct observed pages / page_count; not verified reading. Self-entered email is not verified identity.
- Minimize personal data, retention and IP/user-agent collection; disclose analytics; settle applicable privacy requirements before launch.
- Revoke access on link/document removal; keep historical analytics as allowed by data retention policy. No document replacement before versioning. Use storage cleanup for abandoned uploads/deleted objects.
- Subscription limits checked server-side. Webhooks verified and idempotent; do not store payment card data.

## 8. Suggested repository structure
src/{identity,workspace,documents,sharing,analytics,billing}/
src/infrastructure/{database,storage,email}/
src/app.module.ts, src/main.ts
views/layouts/{app,auth,public,viewer}.ejs
views/components/{sidebar,header,breadcrumbs,modal,pagination,empty-state,flash-message}.ejs
views/{marketing,auth,dashboard,documents,sharing,viewer,analytics,settings}/
views/documents/partials/, views/sharing/partials/, views/analytics/partials/
public/{css,js,assets}/
prisma/schema.prisma and migrations/
docs/PROJECT_CONTEXT.md, AGENTS.md, README.md

## 9. Implementation sequence and initial task
0. Install optional OpenAI frontend-skill in Codex if available; Figma MCP optional. Neither is a dependency of the product.
1. Prototype: design system, original visual design, actual EJS pages/layouts/partials, sample data, HTMX and Alpine interactions. Build and run locally, inspect desktop/mobile. No real auth/storage/database/billing yet. Simulate the end-to-end journey: upload -> share -> visitor access -> analytics.
2. Implemented vertical slice: registration, login/logout, PostgreSQL sessions, workspace membership and authorization via Prisma. Verification emails use Resend with single-use confirmation links. A requested email change takes effect only after confirmation from the new inbox. Password recovery uses single-use email links and revokes existing sessions on success.
3. Persistent folders and documents, signed uploads to private S3-compatible storage, PDF validation and static Office-to-PDF previews with internal Gotenberg. PostgreSQL stores processing leases.
4. Implemented: PostgreSQL-backed share links, link-scoped visitor grants and viewing sessions. Revocation, expiration, document availability, grant revision and download settings are checked on the server.
5. Implemented: persistent session, page and initiated-download analytics; visibility-aware batched page intervals; workspace, document and link reports; daily deduplicated opening emails to the verified uploader via Resend.
6. Implemented: workspace invitations with verified account matching, seven-day single-use links, cancellation, and workspace switching. Implemented: revision 4 workspace quotas and hybrid pricing metadata. Implemented: private client rooms, scoped recipient access and room quotas. Next: room-scoped document requests, submission review and reminders, then provider integration and launch testing.

Acceptance of first prototype: navigable links, correct private/public layouts, list/detail/tabs, working mock upload and share modal, viewer access and page interactions, illustrative analytics, empty/loading/error states, responsive design. Clearly label mock functionality and don't persist secrets. Use actual target stack from the start, not React prototypes.

## 10. Unresolved decisions
Product name/domain, visual brand, billing/payment provider and availability for Colombian business, validation of pricing and limits, actual ICP and demand validation, storage and retention policies, PDF scanning/processing details, operational costs, analytics consent and privacy/legal requirements for intended markets. Validate rather than assume. Verified recipient access is implemented for individual share links on all plans. Settings → Audit log records share link changes, the workspace invitation lifecycle, member role changes and removals on all plans. Owners and admins can review entries per workspace. Account-level authenticator MFA with single-use recovery codes is available on all plans. Settings → Security shows the account holder their latest 20 MFA activation, deactivation and recovery-code use events across workspaces. Owners and admins manage rooms; verified senders can invite recipients. Members can browse rooms in their workspace. Invited recipients can reverify their email from the stable room URL when their 24-hour session expires. Recipient authorization lasts until revocation, archive or the optional room-wide closing date (inclusive, UTC). Broader security-event coverage and Document Requests remain planned. See revision 4 for the proposed entities, authorization model and release prerequisites.
