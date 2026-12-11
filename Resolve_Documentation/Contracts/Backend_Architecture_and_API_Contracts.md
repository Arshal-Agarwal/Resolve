# Backend Architecture and API Contract

**Status:** Normative target contract for backend implementation
**Scope:** Resolve services and the existing `resolve-web` prototype
**Version:** 1.0
**Decision rule:** This document resolves cross-service ownership and behavior. Service OpenAPI files remain the endpoint-level source for their service, but must be brought into conformance with this contract. The earlier `Backend_ImPLEMENTATION.md` is an implementation-gap plan, not an authority when its recommendations differ from this contract.

## 1. Architecture decisions

1. Keep the existing service architecture and technology choices. Do not replace services with a monolith.
2. Keep Authentication, Organization, RBAC, User & Team, Document and Audit as separate bounded services. Add Case Management, Workflow & Work Execution, and Notification as the roadmap already specifies.
3. Use a thin public API gateway/composition component as an edge deployment component, not a new domain service. It routes owned APIs and implements only cross-service search, dashboard/health aggregation and explicitly composed use cases. It never owns domain records or bypasses service authorization.
4. A service is the sole writer and API owner of its domain data. Other services retain identifiers and read through documented APIs/events; they do not write another service's database.
5. Browser code uses public `/api/v1` routes only. It never calls internal endpoints, direct databases, Kafka, Redis or object storage.
6. Synchronous REST is used where a user command needs an authoritative result, validation or gate decision. Kafka is used for durable propagation, projections, notifications and audit/indexing consumers—not as the only mechanism for an immediate authorization or workflow-gate decision.
7. There is no distributed database transaction. Cross-service commands use idempotent operations, persisted operation state and retry/compensation where applicable. A Kafka outage must not make an otherwise valid core write appear to have failed after it committed.
8. Use UUIDs for persisted entity identifiers. Prototype seed IDs and local-storage identifiers are not production identifiers. Public DTOs use ISO-8601 UTC timestamps.
9. `tenantId` is the canonical security-context name and means the UUID of an organization. Existing/public DTOs may retain the UI-facing `organizationId`; adapters must map it to the same UUID. A slug is a lookup key, never an authorization boundary.

## 2. Service ownership and public route boundaries

| Service/component | Exclusive domain ownership | Public route namespace | Must not own |
|---|---|---|---|
| API Gateway / Composition | Public routing, request correlation, search aggregation, dashboard aggregation and sanitized service-health aggregation | `/api/v1/search`, `/api/v1/dashboard`, `/api/v1/dashboard/summary`, `/api/v1/health/services`; routes owned APIs unchanged | Domain records, policy decisions, direct database access |
| Authentication | Credentials, password setup/reset, MFA challenges, access/refresh sessions, token issuance and revocation | `/api/v1/auth` | User/team profile, organization, role or permission records |
| Organization | Organization identity, slug, lifecycle and tenant provisioning orchestration | `/api/v1/organizations` | User, team, role, case or workflow records |
| User & Team | User profile/status, teams, memberships and invitations/profile lifecycle data | `/api/v1/users`, `/api/v1/teams` | Credentials/session issuance or role/permission assignments |
| RBAC | Permission catalogue, role definitions, role-permission links, user-role assignments and effective permissions | `/api/v1/rbac` (including `/api/v1/rbac/roles` and `/api/v1/rbac/permissions`) | User/team profile or domain record visibility data |
| Case Management | Case identity/reference, case fields, assignment relationships, lifecycle state/history, comments and case activity projection | `/api/v1/cases`; `/api/v1/cases/summary`; nested `/comments` routes | Workflow definitions/runtime, document bytes/metadata, raw audit ledger |
| Workflow & Work Execution | Immutable workflow definitions/versions, workflow instances/stage progress, task templates, runtime tasks and approvals | `/api/v1/workflows`, `/api/v1/workflow-instances`, `/api/v1/tasks`, `/api/v1/tasks/search`, `/api/v1/approvals`, `/api/v1/approvals/summary`; case-nested routes may alias these owners | Case identity/lifecycle, user/team/role records, document metadata |
| Document | Document metadata, versions, scan state, object-storage keys and typed resource associations | Canonical `/api/v1/documents`; `/api/v1/documents/summary`; legacy case-nested routes are compatibility aliases to this service | Case/workflow/task/approval lifecycle or object authorization policy |
| Audit | Append-only technical/business audit records and audit query API | `/api/v1/audit` | Mutable business state or user-facing notification state |
| Notification | Notification delivery records, per-user inbox/read state and delivery attempts | `/api/v1/notifications` | Source business state, permission decisions or audit records |

### 2.1 Route ownership rules

- A route's resource noun does not change its owner when nested under a parent. For example, `GET /api/v1/cases/{caseId}/documents` remains Document Service-owned; it is a compatibility alias for the document association API.
- The same applies to `/cases/{caseId}/tasks` and `/cases/{caseId}/approvals`: Task/Approval data belongs to Workflow & Work Execution. `/cases/{caseId}/comments` belongs to Case Management.
- Public route aliases must delegate to the one owner and share its authorization, validation and response schema. They must not become a second implementation.
- `/internal/v1/**` is service-only and is never exposed by the public gateway.
- RBAC owns both `/api/v1/rbac/**` and any role-oriented public alias. Do not create a second role-management implementation.

## 3. Frontend feature-to-owner map

The following covers the prototype's current surfaces. It separates the public API owner from any cross-service composition.

| Prototype feature / surface | Owner and contract |
|---|---|
| Login, logout, session refresh, password setup/reset, MFA | Authentication |
| Organization list/detail/create/edit/suspend/reactivate and organization context | Organization; Authentication issues a token scoped to an authorized tenant |
| Dashboard cards, distributions, recent cases/activity, unread count and service cards | Gateway `/dashboard` and `/health/services`, aggregating authorized Case, Workflow, Document, Audit, Notification, User & Team and service health data |
| Case list/search/filter/sort, create/detail/edit/archive, assignment, status and history | Case Management; global search is composed by Gateway |
| Case comments and threaded replies | Case Management |
| Case tasks, task assignments, completion, stage gates and workflow-generated tasks | Workflow & Work Execution |
| Workflow list/detail/create/edit/archive and visual stage/node definitions | Workflow & Work Execution |
| Workflow runtime stage progress, completed-node state and stage decision/conviction notes | Workflow & Work Execution; `stageIndex` is a projection, not the persisted authority |
| Approval list/detail/request/approve/reject/expiry | Workflow & Work Execution |
| Document list/upload/download/delete, scanning status and associations | Document; parent visibility is checked with the owning service/policy before access |
| Audit list and resource/case timeline | Audit owns raw records; Case Management owns the user-facing case timeline projection |
| In-app notifications, read/unread state and notification count | Notification |
| User list/detail/create/edit/disable, invitations, teams and memberships | User & Team; Gateway may compose onboarding where one UI operation spans owners |
| Role list/detail/create/edit/assignment and permission catalogue | RBAC; effective user permissions are exposed through Authentication bootstrap/session response |
| Global search across cases, workflows, tasks, users, teams and roles | Gateway, with tenant and record visibility enforced by the relevant owner or its authorized query API |
| Prototype identity switching / demo seeded data | Not a production capability. Replace with server-authorized authentication and tenant-context issuance; never trust browser-selected identity or organization IDs. |

## 4. UI field-to-API mapping

All tenant-scoped server objects carry `id`, `organizationId` (DTO name for canonical `tenantId`), and applicable `createdAt`/`updatedAt`. Global catalogue objects may omit `organizationId`. Fields described as display projections are not sources of authorization.

| Prototype model / UI fields | Authoritative API mapping and ownership |
|---|---|
| `Organization`: `id`, `name`, `slug`, `status`, `createdAt` | Organization DTO. `status` is `ACTIVE` or `SUSPENDED`; suspend/reactivate are commands, not arbitrary status writes. |
| `User`: `id`, `name`, `email`, `organizationId`, `department`, `status` | User & Team profile DTO; `name` maps to profile display name; canonical user status remains `ACTIVE|INACTIVE|SUSPENDED`, projected as `active` for `ACTIVE` and `disabled` for `INACTIVE|SUSPENDED`. Credential state is not returned. Administrative status commands use canonical values, never the lossy UI enum. |
| `User.role` | Compatibility display category only. RBAC `roleIds`, role records and one explicitly designated primary role are authoritative. Projection: Platform Super Administrator/Organization Administrator → `Administrator`; Case Manager/Workflow Manager/Approval Manager → `Manager`; Security Operations Analyst/Compliance Analyst → `Investigator`; Auditor/Standard Employee → `Reviewer`. Never authorize from this label. |
| `User.teamId` | Primary team membership ID, or `null`; `teamIds` is the authoritative membership collection. User & Team supports multiple memberships. At most one membership is marked primary; do not silently select an arbitrary team. |
| `Team`: `id`, `name`, `description`, status | User & Team team DTO; `ACTIVE` teams are returned in normal lists, `INACTIVE` means archived. Memberships are separate history-preserving relationships and are not cascaded on archive. |
| `CaseRecord`: `id`, `ref`, `title`, `summary`, `priority`, `status`, `owner`, `createdAt` | Case Management. `ref` is a stable human-readable reference; `summary` maps to description. `owner` is a display projection of `ownerUserId`; `createdBy` remains the distinct creation actor. `priority` is `low|medium|high`. `status` is the four-state UI projection defined in §5; `lifecycleState` is also returned. |
| Case assignments / visibility fields: `assignedUserId`, `assignedTeamId`, `assignedRoleId(s)`, `relatedUserIds`, `relatedRoleIds`, `createdBy` | Case Management owns assignment/relationship IDs and creator ID. Related identities may be projected but are not caller-controlled authorization grants. RBAC and the record-access policy decide access. |
| Case workflow fields: `workflowId`, `stageIndex`, `completed`, `stageConviction` | `workflowId` references a pinned workflow definition version on the Workflow instance. `stageIndex` and `completed` are derived from runtime stage/node/task records. `stageConviction` maps to the runtime stage's decision note. These are never maintained as independent case columns. |
| `TaskRecord`: `id`, `caseId`, `title`, `description`, `status`, `priority`, `assignee`, `assigneeUserId`, `assigneeTeamId`, `dueDate`, `requiredForStage`, `dependsOnTaskId`, `completedAt`, `createdAt` | Workflow & Work Execution runtime-task DTO. `assignee` is display-only; IDs are authoritative. Status is `pending|in_progress|completed|cancelled`. A task may reference a template node/version or be an independent case task. |
| `Workflow`: `id`, `name`, `description`, `status`, `stages`, `createdAt` | Workflow definition DTO. Status is `draft|active|archived`; stages/nodes are versioned definition data. Creator/assignment/related-user/role values are references/projections, not embedded copies of user or role records. |
| `WorkflowStage`: `id`, `name`, `description`, `nodes` | Versioned definition-stage DTO; ordering is explicit and stable. Node `kind` is `task|approval`; `parentId` is an intra-definition relationship, not a runtime-task ID. |
| `ApprovalRequest`: `id`, `caseId`, `requestedBy`, `approver`, `status`, `reason`, `decisionNotes`, `createdAt`, `decidedAt`, `expiresAt` | Workflow & Work Execution. `requestedBy`/`approver` are display projections; `requestedByUserId`, `approverUserId`, `approvalRoleId`, and assignment/related IDs are authoritative references. Status is `pending|approved|rejected|expired`; `decidedAt` maps to decision time; the owner computes expiry and rejects decisions after expiry. |
| `DocumentRecord`: `id`, `caseId`, `filename`, `mimeType`, `sizeBytes`, `uploadedBy`, `createdAt`, `scanStatus` | Document metadata DTO. `fileId` maps to public document `id`, not an object-storage key. `originalName` maps to `filename`, `size` to `sizeBytes`, `uploadedAt` to `createdAt`; `mimeType` and `uploadedBy` are server-validated. `caseId` is a nullable convenience projection derived from an association/parent. `scanStatus` is `pending|clean|infected|failed`; infected/failed/pending objects are not generally downloadable. |
| `AttachmentRelationship`: `id`, `fileId`, `entityType`, `entityId`, `uploadedAt`, `uploadedBy`, optional `description` | Document association DTO. `fileId` is document ID; entity fields use the enum and rules in §7. `description` is association metadata. Bytes are uploaded through the Document API to object storage; browser `Blob`/IndexedDB state and `storageType: "indexeddb"` are not API fields. `lastModified` is untrusted client file metadata and may be retained only as optional source metadata, never as authoritative creation/update time. |
| `Comment`: `id`, `caseId`, `author`, `body`, `parentId`, `createdAt`, `isEdited` | Case Management comment DTO; author is a display projection, `authorId` is authoritative, `parentId` is nullable, and `isEdited` reflects preserved edit history. |
| `AuditEvent`: `id`, `caseId`, `actor`, `action`, `resourceType`, `resourceId`, `details`, `timestamp` | Audit owns immutable source event. `caseId` is nullable for non-case events; the case timeline includes only events associated with that case and is a separately shaped Case Management projection. Resource types are `case|task|approval|document|comment|stage|organization|user|team|role`. `details` is a safe human-readable summary; raw old/new values are privileged and redacted. |
| `Notification`: `id`, `type`, `title`, `body`, `relatedResourceId`, `isRead`, `createdAt` | Notification. Persist `recipientUserId`, `relatedResourceType`, and `readAt`; `isRead` is `readAt != null`. Initial UI types map to canonical event types: `case_assigned`, `approval_requested`, `case_resolved`, `mention`. |
| `ServiceStatus`: `name`, `status`, `detail` | Gateway health projection from liveness/readiness probes. `detail` is sanitized operational text; never return credentials, internal hostnames, stack traces or dependency secrets. |
| `RoleRecord` / `Permission`: IDs, names, descriptions, permission codes | RBAC role and permission catalogue DTO. Permission codes are the canonical codes in §9, not display labels. |
| `RoleRecord`: `id`, `name`, `description`, `isSystemRole`, `permissionIds` | RBAC role DTO; `permissionIds` resolve to canonical permission records. System-role mutation restrictions are enforced by RBAC. |
| `Permission`: `id`, `code`, `description`; `UserRoleAssignment`: `userId`, `roleId`, `assignedAt` | RBAC owns permission catalogue and user-role assignment. At most one assigned role per user/tenant is marked primary for the UI display projection. Expose assignment actor and tenant in administrative/audit contexts; the prototype subset is only a display projection. |
| Store-only values: `selectedOrganizationId`, `toast`, `busyAction` | Local navigation/feedback state only; no backend persistence or authorization meaning. The organization selection is replaced by authenticated tenant context. |
| Search result | Gateway discriminated union: `type`, `id`, `title`, `subtitle`, `href`, `updatedAt`, optional safe highlights. Each result references an entity and owner; it is not a new resource. |

## 5. Case lifecycle and UI status projection

The SRS lifecycle is canonical and persisted by Case Management:

`OPEN → ASSIGNED → INVESTIGATION → REVIEW → APPROVED or REJECTED → RESOLVED or REOPENED`

Only valid edges in this state machine are accepted. To make the SRS's reopened state actionable, the contract fixes its next edge as `REOPENED → ASSIGNED`; reopening therefore requires a valid assignee, and normal assignment/investigation/review gates apply again. Case lifecycle commands enforce the action-specific permission and state-machine rules; workflow task/approval eligibility is owned by Workflow and is checked through its stage-advance operation. `lifecycleState` is the source of truth and is always returned in the case DTO.

The prototype has only `open|in_review|blocked|resolved`. It is a lossy display projection, not a replacement lifecycle:

| Canonical lifecycle state / condition | UI `status` |
|---|---|
| `OPEN`, `ASSIGNED`, `INVESTIGATION`, `REOPENED` | `open` |
| `REVIEW`, `APPROVED` | `in_review` |
| `REJECTED` | `blocked` |
| `RESOLVED` | `resolved` |

The UI `blocked` state is also used for an explicit active-case block. Store that as a separate `blockedAt`/`blockReason` condition; do not invent an SRS lifecycle enum. A resolved case remains `resolved`, even if historical block data exists. The projection precedence is `RESOLVED` → `resolved`; else `REJECTED` or active block → `blocked`; else `REVIEW|APPROVED` → `in_review`; else `open`.

Clients cannot PATCH the four-state projection as a raw enum. They call explicit transition/block/unblock commands. Invalid transitions return `409` with a stable error code and current version/state. Workflow `stageIndex` is an independent runtime concept and must not be used to overwrite case lifecycle state. A stage-advance request is a separate idempotent Case-to-Workflow command requiring `convictionNote`; Case records the operation and does not report success until Workflow returns its stage result. An unavailable Workflow dependency returns `503`.

## 6. Workflow definition, runtime and task-template decisions

- Workflow Service owns immutable definition versions and mutable runtime instances. Editing an active workflow creates a new version; it never mutates a version pinned by a running instance.
- A runtime instance stores `workflowId` plus `workflowVersion`; this exact version remains pinned for its lifetime unless an explicit migration operation is introduced later.
- Definition stages and nodes are templates. A node has stable definition ID, kind, title, stage/order, optional parent node, and typed configuration.
- Runtime tasks are separate rows with stable runtime IDs and foreign references to the originating workflow instance and optional template node/version. They snapshot the applicable title, description, required flag, assignee rule, due-date rule and priority at instantiation. Editing a template cannot silently alter an existing task.
- Independent case tasks have no template-node reference and remain valid runtime tasks.
- Approvals are runtime records linked to case and a pinned workflow instance/stage, with an optional originating approval-template node for ad-hoc stage requests. They snapshot requester, designated tenant user or role, reason and expiry. Approvers can approve or request changes; change requests preserve the gate and feedback history until the case team resubmits. Expired requests cannot be decided or resubmitted.
- Workflow writes approval request, decision, and change-request events to its transactional outbox with the approval mutation using `resolve.approval.requested`, `resolve.approval.completed`, and `resolve.approval.changes_requested`; relay delivery is independent of request success.
- `completed[]` in the UI is a derived list of completed runtime node/task IDs. `stageConviction` is a stage decision note, not a state machine status.
- Workflow stage advancement is a synchronous, idempotent command. The Workflow owner checks required runtime tasks, dependencies and approvals under a serialized transaction before advancing. Case Management remains sole owner of case lifecycle transitions and exposes the coordination command; it persists an operation before calling Workflow, blocks conflicting Case writes while pending, and increments the Case version only after Workflow confirms success. Both services persist operation results so a retry reconciles an uncertain response without silently advancing twice. The internal Workflow endpoint accepts only a signed Case Management service token.
- The SRS's structured `IF/THEN` rule capability is owned by Workflow Service. Initial supported action types are `REQUIRE_APPROVAL`, `CREATE_TASK`, and `SEND_NOTIFICATION`; conditions/actions are typed, versioned configuration, not arbitrary executable code. The current prototype's stage/node editor does not imply a browser-facing general rule-language editor.

## 7. Document association types

Document Service owns each document and its association rows. Association is many-to-many and explicitly typed. The complete supported UI entity-type enum is:

`document`, `case`, `case_task`, `workflow_task`, `workflow`, `approval`

`document` is a document-to-document relationship only if a future feature explicitly requires it; it does not mean “unassociated upload”. The other values identify the exact owning resource type and UUID. `case_task` and `workflow_task` are distinct compatibility types; both resolve to Workflow & Work Execution runtime-task ownership, with `case_task` denoting an independently case-created task and `workflow_task` denoting a task instantiated from a workflow template. If a runtime task belongs to both a case and a workflow, use its canonical runtime-task association (`workflow_task`) and derive the case relationship through the parent; do not create duplicate associations that multiply access.

Every association stores tenant ID, document ID, resource type and resource ID. Document Service validates resource existence and tenant match through the resource owner before creating an association. Reads/downloads enforce both document permissions and visibility of the associated parent resource. Case-nested document APIs are aliases to this contract. Storage keys and pre-signed URLs are never persisted in or returned as stable public identifiers.

## 8. Public API ownership and endpoint inventory

All public resource APIs use `/api/v1`. The list below freezes ownership and route boundaries; each implementation task supplies complete endpoint schemas and OpenAPI operations.

| Public API area | Owner | Contract boundaries |
|---|---|---|
| `/auth/**` | Authentication | Login, refresh rotation, logout/revocation, MFA, password setup/reset, current session/bootstrap, authorized tenant-context issuance |
| `/organizations/**` | Organization | Organization CRUD/lifecycle, membership discovery needed for tenant selection, provisioning orchestration |
| `/users/**`, `/teams/**` | User & Team | Profiles, provisioning, invitation delegation, status, teams, memberships, and tenant-scoped RBAC role-assignment proxy |
| `/rbac/**` | RBAC | Permission catalogue, role CRUD, user-role assignment/revocation, effective permissions |
| `/cases/**`, nested `/comments/**` | Case Management | Case CRUD/list/history/lifecycle/assignment/comments; filterable search endpoint for cases |
| `/workflows/**`, `/workflow-instances/**` | Workflow & Work Execution | Definition/version CRUD, runtime creation/progress/advance |
| `/tasks/**`, `/cases/{caseId}/tasks/**` | Workflow & Work Execution | Runtime task CRUD/list/assignment/completion; nested alias is optional but must remain same owner |
| `/approvals/**`, `/cases/{caseId}/approvals/**` | Workflow & Work Execution | Request/list/detail/decision/expiry |
| `/documents/**`, legacy `/cases/{caseId}/documents/**` | Document | Metadata, upload initiation/completion, association, scan status and authorized download |
| `/audit/**` | Audit | Authorized paginated append-only audit query |
| `/notifications/**` | Notification | Recipient-scoped inbox, unread count and read-state commands |
| `/search` | Gateway | Authorized global search; supported types `case`, `workflow`, `task`, `user`, `team`, `role` |
| `/dashboard/summary` | Gateway | Tenant and record-access-scoped counts, distributions, recent data and unread count |
| `/health/live`, `/health/ready` | Each service | Liveness and dependency-aware readiness; no domain authorization data |
| `/health/services` | Gateway | Sanitized status for configured services/dependencies; never reports operational when readiness fails |

### 8.1 Tenant context and onboarding

- A login identifies a tenant by slug or a tenant-selection flow; Authentication resolves it to an organization UUID and verifies membership/status before issuing a tenant-scoped token.
- Tenant switching is a server-authorized command that issues a new tenant-scoped access/refresh context only after Organization/User & Team/RBAC checks. A browser cannot change `tenantId` by editing a request or storage value.
- Organization creation and first-administrator provisioning are an Organization-owned orchestration use case; User & Team creates the profile, RBAC assigns the tenant-admin role, and Organization tracks the idempotent operation/compensation. No service writes another service's database.
- `POST /api/v1/organizations` requires `initialAdministratorEmail`. The new tenant remains `SUSPENDED` while User & Team provisions an active profile, RBAC assigns `ORG_ADMIN`, and Authentication confirms invitation delivery; only complete provisioning activates it. Failures are explicit and retryable; the pending administrator email is never returned in API responses and is cleared on success.
- Organization switching is allowed only through an explicit `(principalUserId, organizationId) -> profileUserId` membership maintained by Organization Service. Authentication verifies the organization/profile are active and emails match before issuing a tenant-scoped token. Email equality is a consistency check, not mailbox verification or authorization; the authorized target-tenant administrator's explicit membership grant is the authorization decision. Membership grant/revoke requires `ORG_MEMBERSHIP_MANAGE`; revocation preserves the membership row and immediately marks the shared Redis membership-revocation key.
- Suspension writes a shared Redis deny marker before changing persisted status so all JWT-verifying services reject tenant requests immediately. Reactivation updates persisted status before clearing the marker; Redis failures are fail-closed. Authentication and User & Team also check organization state before login/refresh and tenant writes respectively.
- Organization creation, profile updates, suspension/reactivation, provisioning failures, and explicit membership changes write a service-local transactional audit outbox. The Organization Service relays those events to Audit through Kafka; Kafka being unavailable does not roll back an already-committed business mutation.
- User profile creation and role assignment remain separate ownership operations except where the public UI uses a composed onboarding command. If one operation spans User & Team and RBAC, expose it as an idempotent composition/orchestration use case and report partial failure explicitly; never return success with a missing role assignment.
- User provisioning accepts prototype `fullName`, `email`, and optional primary `teamId`; `username` is optional and generated server-side when omitted. Provisioning does not create credentials or send an invitation. `POST /users/{id}/invitations` explicitly delegates delivery/password setup to Authentication. Role assignment is separately delegated to RBAC after User & Team verifies that the user exists in the caller's tenant.
- User UI status `active|disabled` maps to canonical `ACTIVE|INACTIVE`; `SUSPENDED` also projects to `disabled`. User deactivation preserves user, role, membership, and external assignment identifiers. Team `DELETE` is an archive operation (`status=INACTIVE`), never a physical delete. It ends current memberships while preserving their history and team references.
- Membership rows have stable IDs and an `leftAt` end timestamp, so a user may leave and later rejoin without destroying the earlier membership record. The first active team becomes primary; removing or archiving a primary team promotes the oldest remaining active membership deterministically. `teamId` is the primary-team UI projection; `teamIds` contains all current active memberships.
- RBAC owns role assignments and marks exactly one role as primary when a user has roles. The first role assignment is primary; explicit promotion replaces the previous primary, and revoking a primary promotes the earliest remaining assignment deterministically.
- Platform-only organization commands use canonical backend permissions `ORG_CREATE`, `ORG_LIST`, `ORG_READ_ALL`, `ORG_UPDATE_ALL`, and `ORG_SUSPEND`; tenant organization profile changes use `ORG_UPDATE`; explicit cross-tenant membership changes use `ORG_MEMBERSHIP_MANAGE`. `PLATFORM_ADMIN_ASSIGN` protects the system role assignment. These backend permissions are never inferred from prototype display labels.

### 8.2 Search contract

Search accepts `q` (2–120 characters), optional `type` (`case|workflow|task|user|team|role`), zero-based `page`, and `size` (1–100). The unified item shape is `{ type, id, title, subtitle, href, updatedAt, rank }`. Results rank exact matches before prefixes and other matches, then sort by `updatedAt` descending, `type`, and `id`. The gateway requests a bounded prefix from each owner, merges by that ordering, and returns a global page; the maximum browsable window is 100 results and `resultWindowLimited` explicitly indicates additional matches beyond it. Owner query APIs enforce tenant, permission and record visibility before calculating totals. A `403` source is excluded from that caller's search; a source outage returns `503` with sanitized per-source states and never a success-shaped partial page.

Dashboard summary is exposed at `/api/v1/dashboard/summary` (with `/api/v1/dashboard` as a compatibility alias). It returns authorized case totals/status/priority and recent cases, active workflows/users/teams, visible pending approvals, association-visible document scan counts, the caller's unread notification count, authorized recent audit activity, and sanitized service states. Unavailable or restricted metrics are `null` and identified in `sources`; they are never represented as zero. `/api/v1/health/services` returns only configured service names and `operational|degraded|unavailable` states, without URLs, infrastructure checks or upstream response details.

## 9. Canonical permissions and frontend mapping

Canonical permission codes are uppercase dot-free identifiers. Frontend dotted permissions are presentation/configuration identifiers only. API authorization uses the canonical codes below.

| Frontend permission | Canonical backend permission |
|---|---|
| `dashboard.view` | `DASHBOARD_READ` |
| `organizations.view` | `ORG_READ` |
| `organizations.create` | `ORG_CREATE` |
| `organizations.edit` | `ORG_UPDATE` |
| `organizations.delete` | `ORG_ARCHIVE` |
| `users.view` | `USER_READ` |
| `users.create` | `USER_CREATE` |
| `users.edit` | `USER_UPDATE` |
| `users.delete` | `USER_ARCHIVE` |
| `roles.view` | `ROLE_READ` |
| `roles.manage` | `ROLE_MANAGE` |
| `cases.view` | `CASE_READ` |
| `cases.create` | `CASE_CREATE` |
| `cases.edit` | `CASE_UPDATE` |
| `cases.assign` | `CASE_ASSIGN` |
| `cases.delete` | `CASE_ARCHIVE` |
| `case_tasks.view` | `TASK_READ` |
| `case_tasks.create` | `TASK_CREATE` |
| `case_tasks.edit` | `TASK_UPDATE` |
| `case_tasks.delete` | `TASK_DELETE` |
| `workflows.view` | `WORKFLOW_READ` |
| `workflows.create` | `WORKFLOW_CREATE` |
| `workflows.edit` | `WORKFLOW_UPDATE` |
| `workflows.manage` | `WORKFLOW_MANAGE` |
| `approvals.view` | `APPROVAL_READ` |
| `approvals.request` | `APPROVAL_REQUEST` |
| `approvals.approve` | `APPROVAL_APPROVE` |
| `approvals.reject` | `APPROVAL_REJECT` |
| `documents.view` | `DOCUMENT_READ` |
| `documents.upload` | `DOCUMENT_UPLOAD` |
| `documents.download` | `DOCUMENT_DOWNLOAD` |
| `documents.delete` | `DOCUMENT_DELETE` |
| `audit.view` | `AUDIT_READ` |
| `security.view` | `SECURITY_READ` |

Backend-only permissions required to secure existing service operations are `TEAM_READ`, `TEAM_MANAGE`, `TASK_ASSIGN`, `CASE_BLOCK`, `CASE_REOPEN`, `NOTIFICATION_READ`, `NOTIFICATION_MANAGE`, `ORG_MEMBERSHIP_MANAGE`, `AUTH_SETTINGS_MANAGE`, `ORG_LIST`, `ORG_READ_ALL`, `ORG_UPDATE_ALL`, `ORG_SUSPEND`, and `PLATFORM_ADMIN_ASSIGN`. `ORG_ARCHIVE` is the canonical frontend permission for platform organization archival. These permissions do not create extra frontend identifiers. Require both the resource permission and the appropriate record-level policy. In particular, changing an assignee requires `TASK_UPDATE` plus `TASK_ASSIGN`; approval decisions require the matching approve/reject permission and assignment to the caller; archive is soft-delete and cannot erase history.

RBAC seeds all nine prototype roles as immutable global system roles and returns their mapped prototype ID as `frontendRoleId`; the role UUID remains the mutation key. Role-catalog and assignment reads require `ROLE_READ`; role and assignment mutations require `ROLE_MANAGE`. Permission-cache entries are invalidated after assignments and role-permission changes. Revoking the final `ORG_ADMIN` assignment in a tenant returns `AUTHZ_LAST_ORG_ADMIN`; a replacement must be assigned first.

Existing RBAC seed codes are migrated explicitly; they are not accepted as permanent implicit grants:

| Existing seed code | Migration target |
|---|---|
| `ORG_SETTINGS_MANAGE` | `ORG_UPDATE` |
| `USER_MANAGE` | `USER_CREATE`, `USER_UPDATE`, `USER_ARCHIVE` |
| `CASE_DELETE` | `CASE_ARCHIVE` |
| `CASE_APPROVE` | `APPROVAL_APPROVE` and `APPROVAL_REJECT`, assigned only to roles authorized for both decisions |
| `TASK_COMPLETE` | `TASK_UPDATE` |
| `DOCUMENT_READ` | `DOCUMENT_READ` and `DOCUMENT_DOWNLOAD` for roles that previously had both list and download behavior |
| `APPROVAL_DECIDE` | `APPROVAL_APPROVE` and `APPROVAL_REJECT`, assigned only to roles authorized for both decisions |
| `TEAM_MANAGE`, `TEAM_READ`, `CASE_CREATE`, `CASE_READ`, `CASE_UPDATE`, `CASE_ASSIGN`, `TASK_CREATE`, `TASK_READ`, `TASK_UPDATE`, `TASK_ASSIGN`, `DOCUMENT_UPLOAD`, `DOCUMENT_DELETE`, `AUDIT_READ` | Keep matching codes where semantics remain identical; `DOCUMENT_DELETE` maps to `DOCUMENT_DELETE`, and `AUDIT_READ` maps to `AUDIT_READ`. |

Any remaining seed code not listed above is either retained only after semantic review or removed. Migration must update role-permission links and be tested; broad legacy aliases must not silently grant unrelated actions. The nine prototype role IDs map to backend role codes as follows: `role-platform-admin` → `PLATFORM_ADMIN`, `role-org-admin` → `ORG_ADMIN`, `role-security-analyst` → `SECURITY_ANALYST`, `role-case-manager` → `CASE_MANAGER`, `role-workflow-manager` → `WORKFLOW_MANAGER`, `role-approval-manager` → `APPROVAL_MANAGER`, `role-compliance-analyst` → `COMPLIANCE_ANALYST`, `role-auditor` → `AUDITOR`, and `role-standard-user` → `STANDARD_USER`. Their permission arrays and data scopes are exactly those in `resolve-web/src/auth/config/roles.config.ts`, translated through this section. The user-facing role display category in §4 is not an authorization role.

## 10. Tenant isolation and record-level authorization contract

- Every protected query/write is scoped by the tenant UUID from a validated token/service assertion, never by an untrusted request body/query parameter.
- RBAC permission checks are necessary but insufficient. Case, task, approval, document, comment, search, dashboard and download operations also enforce creator/owner, assignee user/team, explicitly related-resource, and documented administrator/auditor policy.
- Parent visibility applies to child tasks, approvals, comments and documents. A direct child ID lookup cannot bypass parent policy.
- Lists, counts, search results and dashboard aggregates apply the identical record-visibility predicate as detail reads. Unauthorized records must not leak via totals, facets, existence checks or error details.
- Cross-tenant or otherwise inaccessible resource IDs return `404` where revealing existence would leak data; authenticated callers lacking a general capability return `403`. Do not vary this policy across aliases.
- Platform-wide scope is granted only by the platform role and policy, not by a missing tenant claim. A regular user has exactly one active tenant context per access token.
- Authorization is evaluated by the owning service on every request; caches are keyed by tenant, subject and policy version and invalidated on role/membership changes.
- Prototype role `dataScopes` have these exact meanings: `platform` = any tenant, still requiring the role's action permission; `organization` = any otherwise-visible record in the active tenant; `team` = records assigned to one of the caller's current teams; `assigned` = records explicitly assigned to the caller, a caller team, or a role held by the caller; `related` = records with an explicit authorized relationship to the caller; `self` = the caller's own profile/self-service records. These scopes constrain access and never grant an action by themselves.
- When a user has multiple roles, authorize an operation only when one assigned role grants the required permission and one of that same role's scopes matches the record relationship. Do not combine a permission from one role with a broader scope from another. Platform scope is evaluated only through the dedicated platform-admin policy.
- RBAC exposes `/internal/v1/authz/record-check` and `/record-check-bulk` for reusable role-plus-scope evaluation. These routes require service authentication and the caller's verified access JWT; subject and active tenant are read from the JWT, never from request fields. The resource owner must tenant-scope its lookup and provide relationship facts and current team memberships from trusted service data. A `recordChain` starts with the requested resource and includes every protected parent; all chain elements must be visible. Tenant custom roles default to `related` and cannot receive `platform`.
- Document Service stores typed, tenant-bound associations for `document`, `case`, `case_task`, `workflow_task`, `workflow` and `approval`. Case, task and approval records are authorized through the parent Case chain; Workflow definitions and runtime resources are verified through their owner. Document Service obtains current team IDs from the caller's User & Team self-profile; it never trusts browser-supplied membership data. Metadata requires `DOCUMENT_READ`, upload/version creation requires `DOCUMENT_UPLOAD`, downloads/previews require `DOCUMENT_DOWNLOAD`, and unlink/archive requires `DOCUMENT_DELETE`.
- Resource owners apply bulk decisions before pagination, totals, facets, dashboard aggregation, search ranking, or returning downloads/URLs. Filtering only after a page/count is computed is not compliant. Resource IDs from another tenant or an invisible record are treated as not found at public endpoints.

## 11. Service-to-service calls and events

### 11.1 Synchronous calls

All internal HTTP routes use `/internal/v1/**`, are network-restricted, and authenticate both the calling service and any delegated actor context. Normalize the existing mixture of HMAC, internal bearer and ad-hoc headers to:

- short-lived audience-bound service credentials (caller identity, target audience, scopes, issue/expiry);
- a verified delegated actor/tenant context when a call represents a user action; the receiving service validates its signature and never trusts arbitrary `X-User-*` headers;
- TLS in transit, least-privilege service scopes, request/trace IDs and explicit timeouts.

User refresh tokens, passwords and browser-held service secrets are never forwarded between services. Internal calls do not use Kafka as a substitute for a synchronous authorization/gate response.

| Caller → callee | Purpose / authority |
|---|---|
| Authentication → Organization | Resolve tenant slug and reject suspended/unknown tenant during login/context issue |
| Authentication → User & Team | Tenant-scoped credential/profile lookup and active-user validation; User & Team owns the physical user record/table (including any legacy credential column) and exposes internal credential operations; Authentication alone owns credential verification/lifecycle policy and never writes the User & Team database directly |
| Authentication → RBAC | Resolve effective permissions for session/bootstrap |
| Organization → User & Team → RBAC | Idempotent first-administrator provisioning; each owner commits its own data and reports operation outcome |
| User & Team → Organization | Validate tenant existence/status for internal administrative operations |
| Case Management → Workflow | Validate workflow/version and synchronously check required task/approval gates before lifecycle transition |
| Case Management → User & Team/RBAC | Core case CRUD persists tenant and relationship IDs in its own PostgreSQL database and applies RBAC record checks using current User & Team memberships. Assignment-reference existence/tenant validation is a remaining follow-up. CRUD, versioning, idempotency, lifecycle projection and the internal Document contract are detailed in `Contracts/Case_Management_Service.md`. |
| Workflow → User & Team/RBAC | Validate task/approver identities and permissions at assignment/decision time |
| Document → Case Management | `GET /internal/v1/cases/{caseId}/authorization-context` with Document Service credential plus delegated caller access token; Case derives tenant from the verified token, returns a trusted relationship snapshot, and uses `404` for missing/cross-tenant cases |
| Document → Workflow | `GET /internal/v1/document-resources/{resourceType}/{resourceId}?organizationId={tenantId}` with the internal service token; Workflow tenant-scopes resource existence and returns parent Case IDs for tasks and approvals |
| Document → User & Team | Read `GET /api/v1/users/{userId}` with the same delegated access token to obtain the caller's current active `teamIds`; validate user and tenant match |
| Document → RBAC | Call `/internal/v1/authz/check` for general permission and `/internal/v1/authz/record-check` with the caller token, trusted team IDs and parent Case snapshot; use `DOCUMENT_READ`, `DOCUMENT_UPLOAD` and `DOCUMENT_DOWNLOAD` as applicable |
| Audit → RBAC | Authorize audit query; audit ingestion is authenticated service-to-service |
| Gateway → owner APIs | Fan-out using the authenticated caller context; owner services enforce record-level access |

The Case/Workflow interaction has one distributed boundary. Case Management owns the public lifecycle command and persists an idempotent operation record; Workflow owns stage/task/approval gate state and makes its gate/advance operation idempotent by operation ID. Case Management must reconcile/retry a committed workflow operation if its own final lifecycle write fails. Neither service claims a cross-database atomic transaction.

### 11.2 Kafka events

Use the existing Kafka contract as the baseline and standardize every domain event on its versioned envelope:

`eventId`, `eventType`, `eventVersion`, `tenantId`, `actorId`, `resourceType`, `resourceId`, `timestamp`, and event-specific `metadata`; `requestId` and `traceId` are optional correlation extensions.

- The owning service writes business state and outbox row in one local DB transaction. Outbox publisher retries delivery.
- Consumers deduplicate by `eventId`, are idempotent, use consumer groups per responsibility and route repeated failures to a named DLQ with observable replay procedures.
- Key case-ordered events by case UUID. Do not claim global ordering.
- Core writes do not depend on broker availability. Outbox backlog is observable and readiness policy is explicit (a broker outage can degrade readiness without falsely undoing committed writes).
- Canonical producers: Organization (`OrganizationCreated`, `OrganizationUpdated`, `OrganizationStatusChanged`, `OrganizationProvisioningFailed`, `OrganizationMembershipGranted`, `OrganizationMembershipRevoked`); Case Management (`CaseCreated`, `CaseAssigned`, `CaseStatusChanged`, `CaseResolved`, comment events); Workflow (`WorkflowInstanceStarted/Advanced`, `TaskCreated`, `TaskCompleted`, `ApprovalRequested`, `ApprovalCompleted`); Document (`DocumentUploaded`, `DocumentScanned`); User & Team (`UserCreated`, `UserUpdated`, `UserStatusChanged`, `UserInvitationRequested`, `TeamCreated`, `TeamUpdated`, `TeamArchived`, membership events); RBAC (`UserRoleAssigned`, `UserRoleRevoked`). Each writes business state and audit outbox in one local transaction. Audit consumes and persists the common envelope.
- Event consumers may build search/dashboard/timeline projections, but projections are not authoritative writes.

## 12. API response, pagination and error conventions

These are the target wire conventions for all public APIs. Existing OpenAPI files and response handlers must be aligned with them as their owning implementation tasks are completed.

### 12.1 Success responses

- Return the typed resource at the response root for single-resource operations. Do not mix `{data: ...}` and raw-resource wrappers within an API family.
- Collection endpoints use this exact zero-based pagination shape:

```json
{
  "content": [],
  "page": 0,
  "size": 20,
  "totalElements": 0,
  "totalPages": 0
}
```

- Default `size` is 20, maximum is 100; invalid page/size/sort/filter input returns `400`. Sort fields are explicitly allow-listed. Page totals and counts are computed after tenant and record-level filtering.
- All timestamps are RFC 3339/ISO-8601 UTC with `Z`. Nullable values are explicitly `null`, not omitted inconsistently. UI-facing enum values use the lower-case values declared in §4; `Organization.status` remains `ACTIVE|SUSPENDED` for prototype compatibility and canonical `lifecycleState` is uppercase as defined in §5.
- Use `201` for creation, `200` for reads/updates/commands with a body, `204` only for successful operations with no body. Include `ETag`/version for optimistic concurrency where relevant.

### 12.2 Error responses

Every public API uses the following shape, including Authentication and RBAC:

```json
{
  "error": {
    "code": "CASE_VALIDATION_ERROR",
    "message": "The request is invalid.",
    "details": [
      { "field": "title", "code": "REQUIRED", "message": "A title is required." }
    ],
    "requestId": "uuid",
    "traceId": "uuid"
  }
}
```

`details` is always present; it is an empty array when no field-level details apply. Never include stack traces, secrets, SQL, internal hostnames, tokens or cross-tenant resource existence. HTTP status remains authoritative. Stable status usage:

| HTTP | Meaning |
|---|---|
| `400` | Malformed request, validation failure or unsupported query field |
| `401` | Missing, invalid, expired or revoked authentication |
| `403` | Authenticated caller lacks the general capability |
| `404` | Missing resource or deliberately concealed inaccessible/cross-tenant resource |
| `409` | Invalid lifecycle/gate transition, stale version, duplicate conflict or idempotency-key/body conflict |
| `413` | File/request exceeds configured size |
| `415` | Unsupported content type/file type |
| `422` | Syntactically valid request violates a domain invariant unrelated to a conflicting current resource/state (for example, an invalid role/tenant combination) |
| `429` | Rate limit exceeded; include `Retry-After` |
| `5xx` | Unexpected/unavailable server/dependency failure; safe generic message and correlation IDs |

Do not return `200` with an error-shaped body, empty success defaults after a failed dependency call, or success when a composed operation is partial.

### 12.3 Idempotency and concurrency

- State-changing public commands accept `Idempotency-Key`; key scope is tenant + authenticated actor + operation. Repeating the same key and payload returns the original outcome; reusing it for a different payload returns `409`.
- Persist operation/result state durably for commands that cross service/database boundaries. Redis may accelerate lookup but is not the sole correctness store for a core mutation.
- Cases use optimistic versioning. A stale `If-Match`/expected version returns `409` and the client must refetch.
- Approval decisions, stage advancement, invitation/provisioning and document completion are idempotent commands.

## 13. Health, migration, seed and configuration conventions

- Every service exposes `/health/live` (process liveness only) and `/health/ready` (required dependency readiness). A dependency failure must never be reported as operational. Gateway health output is sanitized.
- Each service owns its schema and migration history. Migrations are ordered and versioned, applied forward, recorded before service readiness, and safely retryable after interruption. No service migrates another service's schema.
- Development seed data is deterministic, tenant-scoped, explicitly marked as development/test, and never contains reusable production credentials. Seed roles/permissions through RBAC migrations/seeds; seed users through User & Team/Auth-supported flows, not raw writes across schemas.
- Required environment values are documented per service and validated at startup. No hardcoded development credentials, secrets in frontend variables/bundles, or production fallback credentials. Compose defaults are local-only and use an ignored `.env`/example template without secret values.
- PostgreSQL, Redis and Kafka endpoints are configured, not compiled into service code. Redis cache/rate-limit outage behavior is explicit; non-cache-dependent domain writes continue. Kafka uses the outbox and the event conventions above.
- Topic names follow the existing documented prefix `resolve.<domain>.<event>` with schema version in the envelope, not topic names. Every consumer has an explicit group, retry policy and DLQ. Partition by aggregate key where ordering is required; retention is set per event/data policy and documented in the Task 2 infrastructure configuration.

## 14. OpenAPI consistency and migration register

The OpenAPI files are implementation snapshots and currently do not all satisfy the target wire conventions. The following are known conformance items—not open ownership or behavior decisions:

| Existing contract/source | Required conformance |
|---|---|
| Authentication OpenAPI and Authentication Service contract | Keep `/auth` ownership; normalize errors/pagination to §12; align tenant lookup with canonical tenant UUID after slug resolution; document tenant-context issuance, refresh rotation and effective-permission bootstrap. |
| Organization OpenAPI and Organisation Service contract | Keep Organization ownership; normalize current flat error shape; use canonical paging and response schema; document suspension and provisioning orchestration. |
| User & Team OpenAPI and User_Team_Service contract | Keep user/team ownership; normalize error/pagination; align internal lookup on `tenantId` after Auth resolves slug; document multi-team memberships and primary-team projection. |
| RBAC OpenAPI and RBAC Service contract | Keep RBAC ownership; normalize errors; complete canonical permission catalogue and nine role mappings; ensure aliases do not create a second API owner. |
| Document OpenAPI and Document Service contract | Keep Document ownership, including existing case-nested routes as aliases; replace mock auth/permission/case adapters in its implementation task; align error/page schemas and six typed association values. |
| Audit implementation/docs | Add a formal OpenAPI contract; keep append-only ownership and standard pagination/error schema. |
| Case Management, Workflow & Work Execution, Notification | New service OpenAPI files are required in their implementation tasks and must use §§5–12. |
| Gateway/composition | Document `/search`, `/dashboard/summary` and `/health/services` in its OpenAPI; only composed endpoints belong here. |
| Kafka contract | Preserve existing outbox/event concepts and add the mandatory envelope fields, ordering key, idempotency, retention/DLQ policy and owner table from §11. |

No public route is assigned to two domain owners. The potentially ambiguous `/cases/{caseId}/documents` route is explicitly a Document-owned alias; task, approval and comment route ownership is likewise explicit in §§2 and 8.

## 15. Verification checklist for downstream implementation

- [ ] Each UI request/field is mapped in §4 or the feature map in §3; any newly observed frontend field must be added before its service integration is considered complete.
- [ ] All services use the canonical tenant context and fail closed for absent/invalid context.
- [ ] Every public endpoint has one owner, one OpenAPI operation and the shared response/error contract.
- [ ] No user-facing endpoint trusts frontend-supplied role, tenant, creator, assignee or related-user values without owner-side validation and authorization.
- [ ] The SRS lifecycle remains lossless in storage/API while the four-state UI projection follows §5 exactly.
- [ ] Workflow definition versions, runtime instances, template nodes and runtime tasks follow §6.
- [ ] Document associations use only §7 values and enforce parent visibility.
- [ ] Every frontend dotted permission maps to exactly one canonical code in §9; backend-only permissions are documented and never implied by UI display labels.
- [ ] Cross-service commands are idempotent and do not claim distributed atomicity.
- [ ] Collection totals, search, dashboard and downloads apply the same record-level visibility policy as detail reads.
- [ ] Kafka outage, DLQ, duplicate delivery, migration, health, environment and seed-data behaviors conform to §§11 and 13.
- [ ] Existing OpenAPI snapshots listed in §14 are aligned by the owning service tasks before those services are considered integrated.
