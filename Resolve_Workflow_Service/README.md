# Resolve Workflow Service

Workflow Service owns tenant-scoped workflow definitions and their immutable
active versions. It does not own case records, documents, or stored file bytes.
Deleting a workflow through the public API archives its definition; it never
deletes cases or shared files.

## Run locally

Set `DATABASE_URL`, `JWT_JWKS_URL`, `JWT_ISSUER`, `REDIS_URL`, and
`RBAC_SERVICE_URL`, then run:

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
- Consumers pin an instance to `(workflowId, version)`. Runtime instances and
  task execution are intentionally outside this definition-service task.

Protected read routes require `WORKFLOW_READ`; create requires
`WORKFLOW_CREATE`; definition edits require `WORKFLOW_UPDATE`; activation and
archive require `WORKFLOW_MANAGE`.
