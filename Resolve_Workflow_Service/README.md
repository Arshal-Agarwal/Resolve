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
  `(workflowId, version)` and instantiates task-kind nodes from that snapshot.
  Existing instances and runtime tasks never change when a template is edited.
- Independent case tasks have no workflow template reference. Tasks may also
  be attached to a stage of an existing instance and marked
  `requiredForStage`; instance reads report the current stage's required-task
  gate.
- Dependencies are same-case, acyclic, and must be completed before a task
  can be completed. `DELETE /tasks/{taskId}` cancels a pending/in-progress task;
  completed tasks and tasks with dependents cannot be deleted.
- Task lists require `caseId` so case visibility is verified before totals or
  rows are returned. User/team assignments are resolved as active members of
  the verified tenant.

Protected read routes require `WORKFLOW_READ`; create requires
`WORKFLOW_CREATE`; definition edits require `WORKFLOW_UPDATE`; activation and
archive require `WORKFLOW_MANAGE`. Task APIs require `TASK_READ`,
`TASK_CREATE`, `TASK_UPDATE`, `TASK_ASSIGN`, or `TASK_DELETE` as applicable,
plus parent-case visibility and update access.
