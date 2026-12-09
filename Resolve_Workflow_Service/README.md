# Resolve Workflow Service

Workflow Service owns tenant-scoped workflow definitions and their immutable
active versions. It does not own case records, documents, or stored file bytes.
Deleting a workflow through the public API archives its definition; it never
deletes cases or shared files.

## Run locally

Set `DATABASE_URL`, `JWT_JWKS_URL`, `JWT_ISSUER`, `REDIS_URL`,
`RBAC_SERVICE_URL`, `USER_TEAM_SERVICE_URL`, `CASE_MANAGEMENT_SERVICE_URL`,
`INTERNAL_SERVICE_TOKEN`, `INTERNAL_JWT_SECRET`, and `INTERNAL_JWT_ISSUER`,
then run:

```powershell
npm ci
npm run migrate
npm test
npm start
```

In the root Compose stack, the service is available at
`http://localhost:3004` and its PostgreSQL database at host port `5437`.
Configure `WORKFLOW_POSTGRES_PASSWORD` in the root `.env` before starting it.
The API contract is in [openapi.yaml](./openapi.yaml).
The PostgreSQL persistence test is skipped unless `WORKFLOW_TEST_DATABASE_URL`
points to a disposable database; it applies the service migration and leaves
its uniquely tenant-scoped test records in that database.

## Definition and version behavior

- Every workflow belongs to the tenant from the verified access token.
- Definitions have `draft`, `active`, and `archived` states. `DELETE` archives;
  archived workflows remain readable and cannot be edited or reactivated.
- Stages and task/approval nodes have stable IDs and explicit zero-based order.
  Nodes may be nested only under another node in the same stage. Deleting a
  node deletes its nested descendants.
- Activating a draft stores immutable version 1. Every subsequent edit to an
  active workflow stores a new immutable snapshot; existing version snapshots
  cannot be updated or deleted in PostgreSQL.
- Starting an active workflow for a case creates one instance pinned to
  `(workflowId, version)` only when it matches the case's assigned workflow,
  and instantiates nodes from that snapshot.
  Task and approval nodes are snapshotted for the instance; template edits do
  not change existing runtime records.
- Independent case tasks have no workflow template reference. Tasks may also
  be attached to a stage of an existing instance and marked
  `requiredForStage`. Instance reads report the current stage's required-task
  and approval gates.
- Dependencies are same-case, acyclic, and must be completed before a task
  can be completed. `DELETE /tasks/{taskId}` cancels a pending/in-progress task;
  completed tasks and tasks with dependents cannot be deleted.
- Task lists require `caseId` so case visibility is verified before totals or
  rows are returned. User/team assignments are resolved as active members of
  the verified tenant.
- The internal stage-advance command is accepted only from a signed
  Case Management service token. It checks the current stage's required tasks
  and approvals, then advances or completes the instance in one transaction.
  Operation IDs, idempotency keys and successful case versions are persisted;
  retries return the original result, while concurrent attempts for one case
  version conflict.
- Document Service resolves `case_task`, `workflow_task`, `workflow` and
  `approval` association targets through
  `GET /internal/v1/document-resources/{resourceType}/{resourceId}`. This
  internal endpoint requires `X-Internal-Service-Token`, scopes every lookup
  by `organizationId`, and returns the parent `caseId` for runtime tasks and
  approvals so document access still enforces case visibility.
- Approval template nodes create pending runtime approval snapshots. Pending
  requests are assigned to a tenant user or role and capture the requester,
  reason, expiry and immutable workflow-node snapshot. Starting a workflow
  requires a reason for each approval node configured to require one.
- `GET /cases/{caseId}/approvals` and `GET /approvals/{approvalId}` retrieve
  case-authorized requests. `POST /cases/{caseId}/approvals` creates an
  additional request on a stage of the active instance. Approvers can use the
  `/approvals/{approvalId}/approve` and `/reject` commands with an
  `Idempotency-Key`; the assigned user or current member of the assigned role
  must also hold the matching approval permission.
- Expired pending requests are durably marked when approvals or workflow gates
  are read or evaluated; they cannot be decided and block stage advancement
  until replaced. Requests, decisions and expirations write to the
  `workflow_event_outbox` in the same transaction, using the documented
  `resolve.approval.requested` and `resolve.approval.completed` topics; the
  outbox-relay integration publishes them independently of request success.
- Runtime task creation and completion also enqueue `TaskCreated` and
  `TaskCompleted` in `workflow_event_outbox`. The relay publishes approval and
  task events with aggregate keys, retry/backoff, stale-claim recovery, and a
  per-topic DLQ; Kafka availability is not part of task or approval commits.
- Pending, rejected and expired approvals block progression; all current-stage
  approvals must be approved.

Protected read routes require `WORKFLOW_READ`; create requires
`WORKFLOW_CREATE`; definition edits require `WORKFLOW_UPDATE`; activation and
archive require `WORKFLOW_MANAGE`. Task APIs require `TASK_READ`,
`TASK_CREATE`, `TASK_UPDATE`, `TASK_ASSIGN`, or `TASK_DELETE` as applicable,
plus parent-case visibility and update access. Approval APIs require
`APPROVAL_READ`, `APPROVAL_REQUEST`, `APPROVAL_APPROVE`, or
`APPROVAL_REJECT` as applicable, along with parent-case visibility and the
assigned user/role check for decisions.
