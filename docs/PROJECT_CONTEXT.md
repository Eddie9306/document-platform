# Document Exchange Platform — Product and technical context
Product scope and entitlements follow [revision 5](MVP_SCOPE_UPDATE.md). Product name not yet decided.

## 1. Business and vision
This is a separate side project from Cyclomatik, intended to be maintainable by one developer alongside a full-time job. Goal: build a self-service subscription SaaS that can be sold internationally from Colombia, initially in English and Spanish, with the US market and Latin American customers as potential audiences. Do not assume demand or pricing has been validated.

Inspiration: Papermark and DocSend (secure document sharing and analytics), Content Snare (document collection), AirSlate (document workflows). Regional adjacent references: Proposeful, Go.Sincsia, Siigo, Deallink. These are references for functionality, not designs to reproduce. No conclusion of absence of competition or confirmed market gap.

The platform helps clients share, collect, track and organize documents through the communication channels they already use. A workspace can share one document or request one file by secure HTTPS link. A Client Room groups related documents and requests when a client or project needs a continuing space. Initial audiences are small agencies, software development companies and consultants in the US and Latin America. Sharing as a route to acquisition and collection as a reason to return are hypotheses to validate with pilots.

A first-time sender should be able to get a document or request link without configuring a room, folder, team, integration or library import. Aim for under one minute and measure it. A recipient should be able to open the link on a phone, verify access when required, complete the exchange and return later using a browser. External accounts and app installation are optional.

## 2. Current implementation and plan limits
- Register/login, email verification, password recovery; initial personal workspace and owner membership.
- Workspace membership and roles (OWNER, ADMIN, MEMBER); verified invitations and workspace switching.
- Private PDF, Word (DOC/DOCX) and PowerPoint (PPT/PPTX) upload, list/search, folders, move/rename/delete; no document replacement/versioning initially.
- Multiple share links per document, optional password, email collection, expiration, revocation, download preference.
- Mobile-responsive public PDF viewer, page navigation, zoom, full screen, access verification.
- Analytics by document, link and session: opens, page views, approximate active page time, completion, initiated downloads.
- Email notification of document opening (avoid duplicate spam).
- Persistent workspace plan and capacity. Free includes 50 documents, 1 GiB, 25 MiB per file and one seat. Professional includes 250 documents, 20 GiB, 50 MiB per file and two seats. Team includes 1,000 documents, 50 GiB, 100 MiB per file and five seats.
- Regular monthly base prices are USD 0/29/59. Allocated additional seats cost USD 10 on Professional or USD 8 on Team. They increase membership capacity only. All internal roles count; pending invitations and external recipients do not. Introductory prices are proposals. No checkout or automatic plan changes.
- Active room and open request capacities are 1/3, 5/20 and 25/50 respectively. Rooms reference stored documents. Retained submissions use the existing upload quota. Room integration tests cover reference reuse, tenant isolation, revocation and concurrent quota enforcement. Integration tests cover request resubmission, visibility and open-request quotas.
- Free offers 30 days of aggregate analytics. Paid plans offer 365 days with period filters and session detail. The catalog also records future branding capabilities. Security controls are independent of plan.

Outside the MVP are general-purpose file synchronization, shared folders, a CRM or inbox, document editing, electronic signatures, generic workflows, automated WhatsApp messaging and AI. Revision 5 adds JPEG and PNG to the planned request submission formats. The current internal library already supports the PDF and Office formats listed above.

## 3. Stack and architectural decisions
NestJS (Express, unless a concrete reason to use another adapter) + EJS views + HTMX + Alpine.js + Tailwind CSS + TypeScript. One monolith, repository, deployment and application domain. PostgreSQL + Prisma. Local development runs the NestJS app and PostgreSQL together in Docker Compose. The production target is DigitalOcean App Platform, managed PostgreSQL and private DigitalOcean Spaces (S3 compatible). PDF.js for viewer; Chart.js for charts; Resend for transactional email; subscription provider to be chosen. Cookie-based sessions, persistent production session store; no in-memory production sessions. Add Redis/BullMQ only if async volume or operational needs justify them. Avoid SPA, React/Vue, separate API service, CQRS, event sourcing, Kubernetes. PostgreSQL with JSONB for flexible analytics event metadata; ClickHouse only if proven analytics bottleneck.

Feature modules own their HTTP controllers. Identity handles account routes, workspace handles overview and membership settings, documents handles uploads and folders, sharing handles workspace link management and the public viewer, analytics handles reports, billing handles plan settings, and rooms currently owns both room management and document requests. Notifications and storage are supporting capabilities. Controllers handle HTTP, services own business logic, Prisma handles persistence. Keep shared infrastructure in infrastructure/; views and static assets in views/ and public/. Favor simple modular boundaries over strict Clean Architecture ceremony per entity.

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

### Request ownership and access in revision 5

A request belongs to a workspace and has one external recipient. A nullable `roomId` can associate it with a room in that workspace. Publishing produces a dedicated request URL that remains usable through any supported channel and through the room. The server checks request authorization on every checklist, submission, preview, upload and finalization operation. Confidential requests default to verification of the assigned email. Possession of a forwarded URL or membership in the room alone does not authorize reading submissions.

All OPEN requests share the workspace quota regardless of association. Publishing or reopening reserves a slot atomically. Drafts, completed requests, canceled requests and template presets consume no open slot. Completion requires approval of every required item. A due date guides reminders and permits late uploads while access remains active. Retained submissions and revisions consume the existing document and byte quotas. A room references documents; incoming submissions remain private to the authorized recipient and reviewers.

## 5. User experience and screens
Current entry points include authentication, the private workspace, the public document viewer and the recipient room. The sidebar includes Overview, Documents, Rooms, Links, Analytics and Settings. Requests are currently reached inside a room.

The target dashboard and onboarding offer **Share documents**, **Request documents** and **Create a Client Room**. Offer a workspace-wide Requests list with status, recipient and search, alongside the room view. Start with a one-item checklist and reveal advanced controls when needed. Mobile recipients need readable required items, file selection or camera/gallery for supported images, upload progress, retry, confirmation and return access. English is the current UI language; Spanish localization is planned for the same product.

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

Room and request routes in the working tree use `P/rooms/:id/requests` for management and `/room/:id` for recipient access, including item uploads and submissions. Revision 5 proposes `P/requests`, `P/requests/:id` and `/request/:token` for workspace management and the independent recipient flow. Room links should lead to that same request authorization boundary. Detailed proposed routes are in section 4.3 of the scope update.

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
src/{identity,workspace,documents,sharing,rooms,analytics,billing}/
src/infrastructure/{database,storage,email}/
src/app.module.ts, src/main.ts
views/layouts/{app,auth,public,viewer}.ejs
views/components/{sidebar,header,breadcrumbs,modal,pagination,empty-state,flash-message}.ejs
views/{marketing,auth,dashboard,documents,sharing,viewer,analytics,settings}/
views/documents/partials/, views/sharing/partials/, views/analytics/partials/
public/{css,js,assets}/
prisma/schema.prisma and migrations/
docs/PROJECT_CONTEXT.md, AGENTS.md, README.md

## 9. Implementation review and roadmap

The baseline below includes the current working tree. In particular, the room-request slice is present locally. The standalone flow described by revision 5 is planned.

| Area | Evidence in the current implementation | Change needed |
|---|---|---|
| Sharing and onboarding | Individual document links, PDF viewer and analytics work independently of rooms. The overview starts document sharing and room creation. New and existing active document links offer clipboard copy, manual WhatsApp, native device sharing where available and email through Resend. | Bring standalone Request to onboarding when its entry point is available. Extend channel actions to independently authorized request and room links. |
| Request identity | In `prisma/schema.prisma`, `DocumentRequest` has a workspace, a required room and a grant ID taken from `RoomRecipient`. `src/rooms/room-requests.service.ts` checks that room grant when listing, uploading and reading. | Preserve existing IDs, checklists, due dates, assignments, reviews and files in a backward-compatible migration. Introduce request-scoped access for existing assignments, add a direct workspace relationship and make the tenant-consistent room relationship optional. Preserve existing room entry points during transition; never fabricate a room. |
| Collection and review | Room controllers and views support drafts, opening, cancellation, checklist PDFs, corrections and approval. The shared document upload path enforces workspace quotas. All checklist items are required. | Expose the same workflow at workspace and public request routes. Add instructions, required/optional items, snapshot-based templates, safe JPEG/PNG validation and previews, mobile upload progress and retry. Keep PDF page analytics specific to PDFs. |
| Room lifecycle | `src/rooms/rooms.service.ts` cancels open and draft requests on archive and on recipient removal. The current email worker selects requests through an accessible room. | Separate request revocation from room membership. Archive must suspend associated submissions and reminders, including through direct request links. Preserve the request state and its OPEN quota until explicit closure. Unassociated requests continue normally. Reopening a room checks its room quota. |
| Notices | `src/rooms/request-notices.service.ts` uses PostgreSQL claims for an opening email and one due reminder. Resend links currently lead back to the room; failed claims are not retried automatically. | Link to the request itself. Add bounded cadence for outstanding required items, durable idempotent retries, suppression/bounce handling and submission/review notices. Stop reminders on completion, cancellation or revocation. |

### Delivery order

1. **P0 · First link and mobile sharing.** Build on the existing share link, viewer and Resend verification. Put Share, Request and Create room in onboarding as their entry points become available. For manual WhatsApp, open an encoded `wa.me` message containing neutral text and the scoped link. The sender selects the recipient and sends from their own account. Offer native sharing when supported and keep clipboard fallback. A share action records channel selection only. Validate the first document link on a phone without room setup.
2. **P0 · Standalone collection.** Migrate existing requests and grants before enabling roomless creation. Verify the full lifecycle for `roomId = null` and migrated room requests, including expired or forwarded links, cross-workspace access, another recipient in the same room, concurrent publication at the last quota slot, corrections and retained-file accounting. Add bounded checklist templates copied at creation, mobile PDF/JPEG/PNG submissions, bounded concurrent uploads, actual content validation, quarantine/scanning, safe image previews and actionable errors that omit internal usage figures. Finish the Resend delivery and reminder changes above. A recipient must be able to complete a one-item request on a phone without signing up.
3. **P0 · Optional room organization.** Adapt the existing rooms to display authorized associated requests and link to their dedicated URLs. Test archive versus explicit cancellation, quota on reopening, and unaffected standalone requests. Preserve verified document sharing and add basic room activity. Moving requests between rooms is outside this milestone.
4. **P1 · Selected-file import if pilots justify it.** Google Drive is the first candidate. With consent and least-privilege access, import only selected files as copies through the same validated ingestion and quotas. Keep core launch independent of Drive OAuth. Google sign-in is a separate optional convenience.
5. **Billing and launch readiness.** Choose a provider and confirm billing lifecycle before enabling purchases. Verify restore, encryption, retention, abuse limits, tenant isolation and observability on the deployment target. Evaluate time to first link, completion and repeat use with privacy-preserving measurements.
6. **P2/P3 · Later integrations.** After core launch, consider scoped API keys, a versioned public API and signed idempotent outbound webhooks; base automation tools and demand-led storage/CRM integrations on those contracts. Official WhatsApp Business automation is a later commercial and consent decision. The MVP uses manual sharing only.

## 10. Unresolved decisions
Product name/domain, visual brand, billing/payment provider and availability for Colombian business, validation of pricing and limits, actual ICP and demand validation, storage and retention policies, PDF scanning/processing details, operational costs, analytics consent and privacy/legal requirements for intended markets. Validate rather than assume. Verified recipient access is implemented for individual share links on all plans. Settings → Audit log records share link changes, the workspace invitation lifecycle, member role changes and removals on all plans. Owners and admins can review entries per workspace. Account-level authenticator MFA with single-use recovery codes is available on all plans. Settings → Security shows the account holder their latest 20 MFA activation, deactivation and recovery-code use events across workspaces. Owners and admins manage rooms; verified senders can invite recipients. Members can browse rooms in their workspace. Invited recipients can reverify their email from the stable room URL when their 24-hour session expires. Recipient authorization lasts until revocation, archive or the optional room-wide closing date (inclusive, UTC). Broader security-event coverage and room activity history remain planned. See revision 5 for the proposed entities, authorization model and release prerequisites.
