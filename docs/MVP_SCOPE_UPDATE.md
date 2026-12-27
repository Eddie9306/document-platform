# MVP scope update — Document exchange, Client Rooms and workspace entitlements

Status: revision 4 — hybrid pricing approved as the product model (workspace base subscription plus explicitly purchased additional seats); introductory pricing is a proposed offer. The updated document and storage limits are included in each plan, with no paid storage extensions in the MVP. Prices and numeric quotas are working decisions, not validated market demand. This addendum supersedes only conflicting product-scope and entitlement decisions in docs/PROJECT_CONTEXT.md and AGENTS.md. Preserve the existing stack and implemented code. Inspect the repository before changing anything; the current state is reported by the founder as working on document limits per workspace, not independently verified.

## 1. Product direction
Start with secure, bidirectional document exchange for small B2B businesses: share documents, track viewing, request documents and organize exchanges in a lightweight private Client Room. Do not build an enterprise M&A VDR, a general-purpose document editor, a workflow builder, signatures, or any AI feature. No AI SDKs, model processing, embeddings, vector databases or AI settings in the MVP. The product must function without AI.

Initial commercial audience: small agencies, software development companies, consultants. Explore architecture/construction and commercial real estate later. Horizontal product; initially focused commercial messaging. Prefer English UI with Spanish localization in mind. Positioning: "Share, collect and manage client documents in one secure workspace." Do not claim uniqueness: Papermark and DocSend also offer file requests and data rooms, so our working differentiation is an accessible package oriented to ongoing small-business client exchanges, not large transactions. Prices/limits and market demand need testing.

## 2. Plan catalog and commercial model (revision 4)

### 2.1 Commercial pricing — USD per workspace per month
The launch catalog has exactly three plans: FREE, PRO (display name Professional), TEAM. Pricing is a working commercial decision, not validated market demand. These are regular monthly prices for the complete MVP including Client Rooms and Document Requests, not prices for the current partial implementation. The introductory offer is a proposed eligibility-limited discount for the first customers, potentially for the first 12 paid months; confirm eligibility, duration and renewal disclosure before publishing or enabling billing. No annual price has been approved; do not invent one or implement the promotion or payment provider now.

| Plan | Regular monthly price | Introductory monthly base price (proposed) | Included internal seats | Extra seat / month |
| --- | ---: | ---: | ---: | ---: |
| FREE | $0 | $0 | 1 | Not available |
| PRO / Professional | $29 | $19 | 2 | $10 |
| TEAM | $59 | $39 | 5 | $8 |

Regular monthly recurring price = base plan price + purchased additional seat quantity * plan-specific additional seat price. Examples: PRO with 3 seats = $39; PRO with 4 = $49; PRO with 5 = $59; TEAM with 5 = $59; TEAM with 8 = $83; TEAM with 10 = $99. At five seats, PRO with three extra seats and TEAM cost the same at regular prices, but TEAM includes more capacity. Recommend upgrading in the UI; never force or silently change plans. The introductory discount is proposed for the base subscription only; additional seats use the regular seat rate unless a future explicitly approved promotion states otherwise. Do not publish or execute any proposed promotion before its terms are finalized. All figures exclude any applicable tax; future invoice proration/credit timing must be decided and confirmed by the billing provider integration.

Subscription belongs to Workspace, not User. No per-seat surcharge within included seats. The only initial add-on is explicitly purchased additional internal seats on PRO and TEAM; FREE cannot purchase seats and must upgrade. Additional seats increase only the internal membership entitlement, not documents, storage, rooms, requests or analytics. No paid usage overages, automatic upgrades, or other add-ons in MVP. Storage is included in the base price; do not sell extra storage, charge per GB, track billable storage overages, or build storage add-on checkout. Document and storage limits are separate hard workspace quotas, not marketed as unlimited. If capacity is exhausted, the user can free capacity by deleting retained content or explicitly choose a higher available plan; TEAM users at capacity must free space or reduce usage for now. Do not silently upgrade or charge any workspace. External recipients/visitors (including people who upload requested documents or access Client Rooms) do not need paid seats; someone who also holds an active internal membership consumes one seat. Internal OWNER, ADMIN and MEMBER each consume one seat (owner included). A user in multiple workspaces counts in each membership. Pending invitations do not count as active seats but acceptance must atomically check available seats; apply invitation abuse limits. Charge for allocated additional seat capacity, not login activity or accepted memberships; unassigning a person frees capacity for replacement but does not automatically cancel the purchased seat.

No automatic purchase when an invitation or acceptance exceeds capacity. Show included, purchased, used and available seats to authorized billing managers; prompt for an explicit confirmed purchase or plan upgrade when needed. Set an operational abuse/seat cap before production; no hard commercial maximum has been approved. Do not promise unlimited seats. Billing owner/authorized billing administrator must confirm increases and decreases, show new recurring total and any provider-calculated prorated amount before committing. Paid entitlement changes follow confirmed billing state, not client input or optimistic checkout success. For voluntary seat reduction or a plan change that reduces capacity, require enough seats for existing active members or ask the owner to remove/transfer memberships safely first; never remove users or delete documents automatically. Never remove/disable the last owner. Involuntary billing downgrade behavior and any grace period remain a launch-blocking billing policy decision; at minimum prevent new/additional membership grants when over-quota and retain authorized existing data under normal access policy until the approved transition is applied.

### 2.2 Numeric entitlements
Use binary units internally (GiB = 1024^3 bytes; MiB = 1024^2 bytes) and display units accurately and consistently.

| Entitlement | FREE | PRO | TEAM |
| --- | ---: | ---: | ---: |
| Active documents (including incoming submissions retained) | 50 | 250 | 1,000 |
| Total stored original file bytes | 1 GiB | 20 GiB | 50 GiB |
| Max individual file size | 25 MiB | 50 MiB | 100 MiB |
| Base internal seats (including owner) | 1 | 2 | 5 |
| Purchased additional seats | Not available | $10/seat/month | $8/seat/month |
| Active Client Rooms | 1 | 5 | 25 |
| Active document requests (OPEN) | 3 | 20 | 50 |
| Visible analytics history (rolling) | 30 days | 365 days | 365 days |
| External visitors / recipients | No per-seat charge | No per-seat charge | No per-seat charge |

Do not enforce artificial monthly upload counts or charge per visitor. Sharing/links, recipient invitations, page views, and reminders do not consume document slots. No explicit commercial link or view quota at launch; enforce operational rate limits, bandwidth/egress protections, email/event budgets, invitation/link creation limits and abuse controls for all tiers; their exact thresholds remain operational decisions, not advertised unlimited resources. Request quota counts OPEN requests, not checklist items; request items/submissions must also have reasonable technical bounds. Archiving a room frees room capacity, not the storage or document count associated with retained files. Reopening an archived room consumes room capacity and must be checked. Completed/canceled requests free request capacity; reopening consumes one slot. Limits are workspace-wide, not monthly reset counters.

### 2.3 Feature entitlement matrix
All entries marked included describe the intended complete MVP, not necessarily available in the code today. Expose only shipped capabilities in public pricing/upgrade UI; do not label unimplemented features available. FREE analytics is useful enough to demonstrate the product; paid analytics adds deeper investigation, not better underlying security.

| Feature | FREE | PRO | TEAM |
| --- | --- | --- | --- |
| PDF upload, list, search, folders, rename/move/delete | Included | Included | Included |
| Individual document links and multiple links per document | Included | Included | Included |
| Email capture and verified recipient access | Included | Included | Included |
| Password protection, expiry, revoke links | Included | Included | Included |
| Allowlist / restrict access to authorized emails | Included | Included | Included |
| Download permission control (not DRM) | Included | Included | Included |
| Notification on document opening (deduplicated, bounded) | Included | Included | Included |
| Core analytics: document/link view counts, session counts, aggregate active time per page | Included | Included | Included |
| Analytics date-range filters, link-level comparisons and per-session page detail | Not included (aggregate only) | Included | Included |
| Client Rooms: private access, share multiple PDFs, basic activity | Included | Included | Included |
| Document Requests: checklist with due dates, uploads, review/approve/reject | Included | Included | Included |
| Automatic email reminders for incomplete requests (bounded, configurable cadence) | Included | Included | Included |
| Workspace roles, member management, invitations (within seat limit) | Included | Included | Included |
| Account security, MFA, tenant isolation, private storage, authorization, audit logging | Included | Included | Included |
| Custom workspace logo and viewer/room accent color | Not included | Included | Included |
| Remove our product badge in recipient-facing views | Not included | Included | Included |
| Own custom domain, SSO, granular per-file room ACLs, signatures, advanced watermarking, generic workflows, AI | Out of MVP | Out of MVP | Out of MVP |

Baseline audit logs are security records, independent of analytics history/features; handle retention and access according to security/privacy policy, not as a paid-only safety measure. Analytics history is the rolling time window shown and queryable by the customer; it is not a promise of how long raw events, backups or audit data are retained. Establish deletion/retention policy separately before production. Duration is estimated active viewing, not verified reading. External visitors must not see paid internal analytics or other recipients' private submissions. Branding must not permit unsafe custom HTML/scripts. Free workspace owner can manage workspace but no extra member can accept invitations until capacity increases. No difference between the baseline security of free and paid plans.

Future BUSINESS / $99 monthly (10 seats, 100 rooms, 200 active requests, 100 GiB, 5,000 documents) is explicitly not part of the initial catalog or implementation. Its additional reporting, personalization, individual file cap, analytics history, extra-seat price and other entitlements remain undecided; do not advertise, provision or simulate it as available. If current enum uses BUSINESS rather than TEAM, inspect and propose a compatible migration/display-label change; never destructively rename existing subscriptions.

### 2.4 Implementation separation
Keep two distinct concepts:
- Commercial pricing catalog: plan code, display name, regular monthly base price in integer USD cents (0/2900/5900), monthly additional seat price (FREE unavailable/null, PRO 1000, TEAM 800), billing cadence monthly; proposed launch offer is not yet a production entitlement or provider price. No pricing logic in DocumentsService. Future provider product/price IDs and webhook reconciliation must be server-side and verified.
- Entitlement catalog: typed numeric base limits and feature flags, independent of price or discount. Effective member limit = base member limit + confirmed purchased additionalSeats; FREE always has zero additional seats. All other effective limits equal the base catalog; no additionalStorage or storage-overage billing fields, products or entitlement calculations in the MVP. Suggested flags: advancedAnalytics, customBranding, removeProductBadge. Baseline capabilities are available on all plans and are not bypassable security flags. Do not persist duplicate quota values on each document or introduce a dynamic plan builder.

Subscription stores workspaceId, plan code, additionalSeats (non-negative integer, default 0, confirmed allocated add-on quantity), provider status/IDs and billing timestamps as applicable. If adding the field now, use a backward-compatible migration with default zero. No generic SubscriptionAddOn table yet; revisit when other add-ons are approved. Guard quantity changes server-side; do not allow arbitrary browser mutation. Future provider reconciliation for base subscription and extra-seat line item must be signed, idempotent, and handle retries/out-of-order events. FREE is an explicit effective plan; paid access depends on actual billing status once billing exists. No billing-provider integration required just to enforce quotas; keep provider undecided and use server-side plan assignment for local/dev testing only, never self-service arbitrary plan changes. Pricing metadata must not be trusted from browser. Introductory and regular prices have identical entitlements. On a downgrade, retain existing documents and allow authorized access/cleanup as specified below; block quota-increasing writes. Disable paid-only presentation/analytics features without automatically destroying customer files or analytics records; reset public branding to the default when paid entitlement ends. Confirm the actual billing lifecycle (grace period, cancellation, past due) before enabling paid subscriptions.

Suggested interfaces:
- PlanCatalog: get(planCode) -> immutable limits and flags.
- EntitlementsService: resolveForWorkspace(workspaceId) -> effective plan, base limits, purchased additionalSeats and effective limits; assertFeature where applicable. Seat acceptance must use a transaction and consistent workspace/entitlement locking for concurrent acceptance and membership changes.
- WorkspaceUsageService: getUsage(workspaceId) -> counted docs, stored bytes, active internal seats, rooms, requests as implemented. Surface member usage versus effective seat capacity; include a separate purchased-seat count. Future billing-only tests: free rejects extra seats, paid seat increases after confirmation, no auto-charge, same price despite unused purchased seats, seat reassignment without charge, concurrent last-seat acceptance, cross-tenant isolation, voluntary reduction below usage rejected, plan switch reprices extra seats only after confirmation.
- Quota enforcement lives in application services for mutations, not only controllers/UI. Return domain error QUOTA_EXCEEDED with resource, used, limit, and requested delta. Map to consistent 409/422 (follow existing API conventions), render HTMX validation/upgrade state; never expose other tenants' data.
- Keep feature checks server-side for advanced analytics and custom branding when implemented. Create no mocks that claim real payments or real security.
- Update pricing and Settings/Billing views from the same catalog (base price, base seats, additional seat rate, allocated/used/available seats, recurring total preview); clearly label a proposed promotional price and never present it as live until confirmed. The current milestone focuses only on document quota and storage as relevant; later features are specified, not scope to implement now.

## 3. Document quota semantics — immediate milestone
Document count is the number of active, unique stored Document records in a workspace, independent of folder, links, or rooms. Sharing one document with 100 recipients or attaching it to multiple rooms does not create new documents. A received file through a request also consumes a document slot and storage, if retained. Do not build separate storage accounting for submissions.

- Count READY and other retained active status records, plus valid UPLOADING/PROCESSING reservations. Exclude expired reservations, fully deleted records and failed records whose cleanup has finished.
- Storage usage measures committed original file bytes plus reserved bytes for valid pending uploads; physical orphan/deleted-but-not-purged bytes must still be bounded and cleaned up. A delete may free the logical document slot but must not immediately free physical storage quota until the object is confirmed removed (or account it separately via bounded cleanup policy). Never let repeated deletion/upload circumvent storage controls. If recycle bin is implemented, retained trash consumes storage; restoring needs document availability.
- Room documents are references (many-to-many) to Document; do not duplicate binary data.
- New upload checks document count, total bytes and max file size independently. Example FREE: 49 active docs + one live upload reservation = 50; reject a new reservation, regardless of free storage. Similarly, reject a new upload that exceeds the 1 GiB FREE storage limit even when document slots remain. Storage limits are 1073741824, 21474836480 and 53687091200 bytes for FREE, PRO and TEAM respectively; derive these from the GiB constant in the plan catalog rather than repeating magic numbers.
- Use integer byte values safely (BigInt in DB/app as appropriate; serialize explicitly). Do not use floats for stored byte counts.
- Reserve quota transactionally before creating upload URL/object. For current scale, one PostgreSQL transaction locking the relevant Workspace row (SELECT ... FOR UPDATE or equivalent consistent locking) and counting/summing indexed document rows is enough. All paths that reserve, release or adjust quota must follow the same protocol. Avoid separate counters until profiling proves a need. Index workspaceId + status/deletedAt as appropriate.
- Reservation includes expected size, expiration and unique upload/storage identifier. Require current authorized upload permission. Bound expiration; do not hold DB transactions open while calling object storage or scanning.
- Finalize after checking actual stored size and file type; handle mismatch by rejecting/cleaning up or atomically checking additional quota. Validate upload ownership and idempotency; do not trust client size or MIME. Enforce hard upload limits at ingress/storage where supported; if presigned uploads cannot enforce actual max size, implement a safe alternative or quarantine, inspect, clean up and bound abuse. Expired/failed uploads need cleanup and late-upload handling to avoid orphan objects.
- Finalization transitions reservation to committed document without double counting; retry safely. Deletion revokes access immediately; storage cleanup idempotent. Do not permit document replacement/versioning in MVP.
- If plan is downgraded or limits change, never automatically delete customer documents. Existing readable authorized content remains available (subject to normal access and retention); block operations that increase the exceeded resource and allow deletions/archiving, unless a separately agreed billing policy changes access. Show an over-limit warning and upgrade/reduction options.
- Usage is workspace-wide and must not depend on the member making the request. Backend is the enforcement authority; UI can show remaining capacity.
- Add tests: below/exact/above doc limit, storage and max file checks, parallel requests at last slot, tenant isolation, multiple links one doc, room references, expired reservation cleanup, idempotent finalization, failure/release, delete/re-upload, downgrade behavior. For features not yet built, document tests for when they arrive rather than building all at once.

Illustrative UI: Settings/Billing usage section with "49 of 50 documents", "340 MiB of 1 GiB storage", and plan name. When a quota prevents new uploads, show which limit was reached, the usage and the available next actions (free capacity or upgrade if a higher plan is available). Do not disable unrelated actions or offer an extra-storage purchase. Upgrade button must not simulate live payments as real.

## 4. Lightweight Client Rooms — later milestone
A Client Room is a private space within a Workspace, for one customer, project or transaction. It is not a new tenant or an enterprise VDR. The same document can be shared individually or referenced by rooms. Room permissions do not expand access to unrelated workspace documents.

Proposed entities:
- ClientRoom: id, workspaceId, name, description?, status (ACTIVE/ARCHIVED), createdBy, timestamps.
- RoomDocument: id or composite key, workspaceId, roomId, documentId, addedAt/By; unique room/document and tenant-consistent foreign keys.
- RoomAccessGrant: roomId, workspaceId, authorized email or scoped invitation credential, role/capabilities, expiry, revokedAt, verification state. Settle whether existing ShareLink can safely support document-or-room targets (exactly one target) or use separate RoomLink; avoid polymorphic references without integrity. Recheck authorization on every read/write. No public access by default.
- DocumentRequest: id, workspaceId, roomId (initially room-scoped), title, assigned recipient/grant, dueAt?, status (DRAFT/OPEN/COMPLETED/CANCELED), timestamps. OPEN consumes active-request quota. Completed/canceled/draft do not. An archived room blocks new external submissions; define closing behavior for pending requests.
- RequestItem: id, workspaceId, requestId, label, description?, required, status (PENDING/SUBMITTED/APPROVED/REJECTED).
- Submission: id, workspaceId, itemId, documentId, submittedBy/grant, status, timestamps; use Document for stored file, with same quota checks; only assigned recipient and authorized internal staff can see submission. A rejection allows resubmission; retained prior files still consume storage/document quotas. No submission implicitly becomes shared room content.
- AuditLog: workspaceId, actor type/id, action, target type/id, timestamp, sanitized metadata. Separate from viewer analytics; log security-relevant operations, never raw tokens, passwords or document contents. Retention/policy TBD.

MVP scope: room-level access, verified invitee, share existing PDFs, request checklist and due date, submit/review/approve/reject PDFs, bounded email reminders, activity feed, archive/revoke. No granular folder ACLs, enterprise NDA/signatures, multi-party deal Q&A, chat, complex permission builder, or document workflow builder. Avoid broadening accepted file types until secure validation and UX are designed.

Proposed additional screens: Rooms list; Room detail with Shared/Requests/Activity/Access tabs; create room modal; request checklist editor; review submissions; public room with access verification and assigned requests/submissions; private usage/billing page. Keep existing EJS/HTMX/Alpine implementation and design system.

Proposed HTTP routes (P=/app/:workspaceId):
GET/POST P/rooms; GET/PATCH P/rooms/:id; POST P/rooms/:id/archive
GET/POST P/rooms/:id/documents; DELETE P/rooms/:id/documents/:documentId
GET/POST P/rooms/:id/access; POST P/rooms/:id/access/:grantId/revoke
GET/POST P/rooms/:id/requests; GET/PATCH P/requests/:id; POST P/requests/:id/close
POST P/requests/:id/items; PATCH P/requests/:id/items/:itemId
POST P/submissions/:id/approve; POST P/submissions/:id/reject
GET/POST /room/:token and /room/:token/access (page and scoped authentication)
GET /room/:token/documents/:id/content; GET /room/:token/requests/:id
POST /room/:token/requests/:id/items/:itemId/uploads and /uploads/:uploadId/complete (scoped upload authorization and quota)
GET P/settings/billing (usage and plan); actual checkout/webhooks later.
These are proposals; adapt naming to existing conventions. Full HTML for navigation, HTMX partials for mutations and tabs, JSON for programmatic upload/viewer APIs.

## 5. Security and cost boundaries
Baseline across every plan: HTTPS, secure password hashing (Argon2id), safe sessions/CSRF/XSS, rate limits, least privilege, tested tenant boundary, private bucket, short-lived scoped file access, upload type/size validation and quarantine/malware scanning, secret management, encrypted storage/database/backups verified for chosen config, tested restores, audit logging and revocation. MFA for internal accounts before real sensitive production use; email verification/allowlists for room access. Do not promise certification, immediate revocation of already-issued presigned URLs or DRM. PDF.js receiving a raw PDF cannot prevent copying; hide download action only as UX, disclose limitation. For strong view-only restriction, evaluate server-rendered page images later; screenshots still possible. Do not use real confidential documents in mock/testing. No AI or vendor model data flow.
Use existing NestJS monolith, PostgreSQL+Prisma, private DO Spaces, EJS/HTMX/Alpine/Tailwind, PDF.js/Chart.js. Avoid dedicated infrastructure per tenant, unnecessary caches/queues; use durable bounded scheduled cleanup/reminder mechanisms when required. Review storage encryption, data retention/deletion, abuse limits, privacy requirements, backup and incident response before launch. Do not claim legal/regulatory or security certification absent evidence.

## 6. Next implementation order
Current task ONLY: centralize plan catalog with hybrid seat pricing metadata, effective entitlement/usage checks (default additionalSeats=0), and implement safe document-count quota in current flow, with storage/size validation and concurrency where real uploads already exist. If membership is already implemented, enforce its effective seat limit; otherwise defer that implementation. Do not build live seat purchase/cancellation, billing-provider integration or additional add-ons now. Update UI usage, tests and docs; commit separately. Do not implement room, requests, billing integration, or AI as part of this task. If storage upload path is still mocked, do not pretend quota persistence/concurrency is production-ready; design and test with actual DB at the appropriate milestone.
Next: complete sharing/viewer/analytics and security foundation; then lightweight Rooms; then requests/submissions/reminders; then subscription provider, limits and launch; order can be reviewed against current code. Preserve prototype and already implemented screens. Update AGENTS.md and PROJECT_CONTEXT.md to remove contradicting scope exclusions only after reviewing this proposal. Pricing and limits remain easily configurable.
