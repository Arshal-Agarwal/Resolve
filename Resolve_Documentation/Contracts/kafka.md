# Resolve — Kafka Event Schemas & Topic Contracts

**Scope:** every Kafka topic in the system, its producer, its consumer(s), the shared envelope, and the per-event payload schema.
**Status:** Current event contract for the implemented services. Update this document and topic provisioning together when adding or changing events.
**Nature:** business event publishing uses transactional outboxes; all topics share one envelope, differing only in `metadata`.

---

## 1. Topic Ownership & Producer/Consumer Map

Topic creation (partition counts, DLQ config) is a one-time Task 1 job. Once a topic exists, the **producer's** service owns its schema.

| Topic | Producer | Consumer(s) | Why |
|---|---|---|---|
| `resolve.organization.created` | Organization | Audit | Organization lifecycle trail |
| `resolve.organization.updated` | Organization | Audit | Organization profile-change trail |
| `resolve.organization.statuschanged` | Organization | Audit | Suspension/reactivation and provisioning-completion trail |
| `resolve.organization.provisioningfailed` | Organization | Audit | Initial administrator provisioning failure trail |
| `resolve.organization.membershipgranted` | Organization | Audit | Explicit cross-tenant membership grant trail |
| `resolve.organization.membershiprevoked` | Organization | Audit | Explicit cross-tenant membership revocation trail |
| `resolve.case.created` | Case Management | Audit, Search Indexer | Audit trail; search projection (FR-SRCH-03) |
| `resolve.case.updated` | Case Management | Audit | Case profile-change trail |
| `resolve.case.assigned` | Case Management | Workflow, Notification, Audit | Rule triggers; "case assigned" alert (FR-NOT-01); trail |
| `resolve.case.statuschanged` | Case Management | Workflow, **Notification (filtered)**, Audit, Search Indexer | Workflow's main rule trigger; **Notification alerts only when `newStatus == REJECTED`** (FR-NOT-02); trail; search projection |
| `resolve.case.resolved` | Case Management | Notification, Audit | "Case resolved" alert (FR-NOT-02); trail |
| `resolve.case.archived` | Case Management | Audit | Archive trail |
| `resolve.case.blocked` | Case Management | Audit | Case-block trail |
| `resolve.case.unblocked` | Case Management | Audit | Case-unblock trail |
| `resolve.task.created` | Workflow | Notification, Audit | Assignment alert (assignee in payload); trail |
| `resolve.task.completed` | Workflow | Audit | Case Management checks completion synchronously, not via this event |
| `resolve.document.uploaded` | Document | Audit, **OCR Worker**, **Metadata Processor**, Search Indexer | Trail; OCR text extraction (FR-DOC-08, C); metadata enrichment; search projection |
| `resolve.document.scanned` *(new — see §4.11)* | Document Service scan relay | Audit | Persisted malware scan result and outcome |
| `resolve.approval.requested` | Workflow | Notification, Audit | "Approval needed" alert (FR-NOT-02); trail |
| `resolve.approval.completed` | Workflow | Notification, Audit | Decision or expiration alert to requester; trail |
| `resolve.approval.changes_requested` | Workflow | Notification, Audit | Feedback alert to request submitters; trail |
| `resolve.user.created` | User & Team | Audit | Provisioning trail |
| `resolve.user.updated` | User & Team | Audit | Profile-change trail |
| `resolve.user.statuschanged` | User & Team | Audit | Activation/deactivation trail |
| `resolve.user.invitationrequested` | User & Team | Audit | Explicit invitation request trail |
| `resolve.user.roleassigned` | RBAC | Audit | Role assignment trail |
| `resolve.user.rolerevoked` | RBAC | Audit | Role revocation and primary-role promotion trail |
| `resolve.team.created` | User & Team | Audit | Team provisioning trail |
| `resolve.team.updated` | User & Team | Audit | Team name/description change trail |
| `resolve.team.archived` | User & Team | Audit | Soft-archive and membership preservation trail |
| `resolve.team.memberadded` | User & Team | Audit | Team membership addition trail |
| `resolve.team.memberremoved` | User & Team | Audit | Membership end and primary-team promotion trail |

**The pattern:**
- **Producers** — Organization, Case Management, Workflow, Document, User & Team, and RBAC. Administrative identity changes use service-local transactional audit outboxes.
- **Audit** — universal subscriber.
- **Notification** — subscribes to assignment, rejection, resolution, task creation, and approval request/decision events. Recipient expansion is tenant-scoped through User & Team and RBAC internal APIs.
- **Workflow** — both producer (task/approval events) and consumer (`case.*`).
- **Search Indexer, OCR Worker, Metadata Processor, Virus Scanner Worker** — decoupled background workers, not among the 9 numbered service tasks; fold each into its owning service (Document/Case Management) or run as its own small consumer — team's choice, but the consumer relationship itself is real per `SRS.md` §1.2 and must be accounted for in Task 1's consumer-group list.
- **Authentication** — no Kafka involvement. Organization, User & Team, and RBAC publish administrative audit events.

### Consumer group naming
One group per consuming service (not per topic), so multi-topic consumers stay coordinated:

```text
resolve-audit-service
resolve-notification-service
resolve-workflow-service
resolve-search-indexer
resolve-virus-scanner-worker
resolve-ocr-worker
resolve-metadata-processor
```

---

## 2. Transactional Outbox Mechanism

Business write + `outbox_events` row commit in **one** DB transaction (FR-EVT-02); a background Outbox Publisher relays `PENDING` rows to Kafka with retry (FR-EVT-03), marking `PUBLISHED` on ack.

**`outbox_events`** (owned by Case Management, Workflow, and Document). User & Team and RBAC use service-local `audit_outbox` tables with equivalent transactional delivery; their organizations are managed by another service, so those tables do not use a cross-service database foreign key.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | UUID | PK | **Not** the Kafka key — see §7 item 2. Unique per row, so using it as the key would scatter one aggregate's events across partitions. |
| `organization_id` | UUID | FK → `organizations.id`, NOT NULL | Per-tenant DLQ triage without a join. |
| `aggregate_type` | VARCHAR(50) | NOT NULL | `CASE`, `TASK`, `DOCUMENT`, `APPROVAL`. |
| `aggregate_id` | UUID | NOT NULL | **This is the Kafka partition key.** |
| `event_type` | VARCHAR(100) | NOT NULL | PascalCase, e.g. `CaseCreated` — see §7 item 1. |
| `event_version` | INTEGER | NOT NULL, DEFAULT 1 | FR-EVT-06. |
| `payload` | JSONB | NOT NULL | Full envelope (§3). |
| `status` | VARCHAR(20) | NOT NULL, DEFAULT `'PENDING'`, CHECK IN (`PENDING`,`PUBLISHED`,`FAILED`) | — |
| `retry_count` | INTEGER | NOT NULL, DEFAULT 0 | Drives DLQ routing — 5 attempts, see §5. |
| `available_at` | TIMESTAMPTZ | NOT NULL, DEFAULT now() | Next-retry-eligible time. |
| `created_at` | TIMESTAMPTZ | NOT NULL, DEFAULT now() | — |
| `published_at` | TIMESTAMPTZ | NULL | Set on confirmed delivery. |

**Flow:**
```text
1. Producer: business write + outbox_events insert, same transaction
2. Outbox Publisher: polls PENDING rows (available_at <= now())
3. Publish to Kafka, keyed by aggregate_id, topic = resolve.{aggregate_type}.{event_type}
4. On ack: status = PUBLISHED, published_at = now()
5. On failure: retry_count++, available_at = now() + backoff(retry_count)
6. After 5 failures: route to <topic>.dlq
```

Core writes never depend on Kafka (FR-EVT-09, NFR-REL-01) — a stuck row blocks nothing but its own delivery.

---

## 3. Common Event Envelope

```json
{
  "eventId": "b2e1a4c0-1111-4a2b-9c3d-000000000001",
  "eventType": "CaseAssigned",
  "eventVersion": 1,
  "tenantId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "actorId": "9e1071ea-9a3b-4a2f-9e2e-1a2b3c4d5e6f",
  "resourceType": "CASE",
  "resourceId": "c1a2b3d4-0000-4000-8000-000000000042",
  "timestamp": "2026-09-08T10:00:00Z",
  "metadata": {}
}
```

**JSON Schema (envelope):**
```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "resolve.event.envelope.v1",
  "type": "object",
  "required": ["eventId", "eventType", "eventVersion", "tenantId", "resourceType", "resourceId", "timestamp", "metadata"],
  "properties": {
    "eventId": { "type": "string", "format": "uuid" },
    "eventType": { "type": "string", "description": "PascalCase, e.g. CaseAssigned. Matches outbox_events.event_type." },
    "eventVersion": { "type": "integer", "minimum": 1 },
    "tenantId": { "type": "string", "format": "uuid" },
    "actorId": { "type": ["string", "null"], "format": "uuid" },
    "resourceType": { "type": "string", "enum": ["ORGANIZATION", "USER", "TEAM", "CASE", "TASK", "DOCUMENT", "APPROVAL"] },
    "resourceId": { "type": "string", "format": "uuid" },
    "timestamp": { "type": "string", "format": "date-time" },
    "metadata": { "type": "object" }
  }
}
```

**Topic naming:** `resolve.{aggregate_type}.{event_type}`, lowercase aggregate, e.g. `resolve.case.assigned`. Producers and `scripts/create-topics.sh` are kept in sync with this contract.

---

## 4. Per-Topic Event Contracts

### 4.1 `resolve.case.created` — `CaseCreated`
**Producer:** Case Management. **Consumers:** Audit, Search Indexer.

**Metadata schema:**
```json
{ "type": "object", "required": ["caseId"], "properties": { "caseId": { "type": "string", "format": "uuid" } } }
```

**Example:**
```json
{
  "eventId": "b2e1a4c0-1111-4a2b-9c3d-000000000010",
  "eventType": "CaseCreated",
  "eventVersion": 1,
  "tenantId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "actorId": "9e1071ea-9a3b-4a2f-9e2e-1a2b3c4d5e6f",
  "resourceType": "CASE",
  "resourceId": "c1a2b3d4-0000-4000-8000-000000000042",
  "timestamp": "2026-09-08T10:00:00Z",
  "metadata": { "caseId": "c1a2b3d4-0000-4000-8000-000000000042" }
}
```

---

### 4.2 `resolve.case.assigned` — `CaseAssigned`
**Producer:** Case Management. **Consumers:** Workflow (may trigger rules), Notification (FR-NOT-01), Audit.

**Metadata schema:**
```json
{
  "type": "object",
  "required": ["caseId"],
  "properties": {
    "caseId": { "type": "string", "format": "uuid" },
    "previousAssignee": { "type": ["string", "null"], "format": "uuid", "description": "Null on first assignment." },
    "newAssignee": { "type": ["string", "null"], "format": "uuid" },
    "assignedUserIds": { "type": "array", "items": { "type": "string", "format": "uuid" } },
    "assignedTeamIds": { "type": "array", "items": { "type": "string", "format": "uuid" } },
    "recipientUserIds": { "type": "array", "items": { "type": "string", "format": "uuid" } },
    "recipientTeamIds": { "type": "array", "items": { "type": "string", "format": "uuid" } }
  }
}
```

**Example:**
```json
{
  "eventId": "b2e1a4c0-1111-4a2b-9c3d-000000000011",
  "eventType": "CaseAssigned",
  "eventVersion": 1,
  "tenantId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "actorId": "9e1071ea-9a3b-4a2f-9e2e-1a2b3c4d5e6f",
  "resourceType": "CASE",
  "resourceId": "c1a2b3d4-0000-4000-8000-000000000042",
  "timestamp": "2026-09-08T10:05:00Z",
  "metadata": {
    "caseId": "c1a2b3d4-0000-4000-8000-000000000042",
    "previousAssignee": null,
    "newAssignee": "9e1071ea-9a3b-4a2f-9e2e-1a2b3c4d5e6f"
  }
}
```

---

### 4.3 `resolve.case.statuschanged` — `CaseStatusChanged`
**Producer:** Case Management. **Consumers:** Workflow (primary rule-evaluation trigger), **Notification (filtered)**, Audit, Search Indexer.

> Notification only acts on this topic when `newStatus == "REJECTED"` — this is the fix for FR-NOT-02, which requires notifying when a case reaches *either* `RESOLVED` (covered by `resolve.case.resolved`) or `REJECTED` (only ever emitted here, and previously not consumed by Notification at all).

**Metadata schema:**
```json
{
  "type": "object",
  "required": ["caseId", "newStatus"],
  "properties": {
    "caseId": { "type": "string", "format": "uuid" },
    "previousStatus": { "type": ["string", "null"], "enum": ["OPEN","ASSIGNED","INVESTIGATION","REVIEW","APPROVED","REJECTED","RESOLVED","REOPENED", null] },
    "newStatus": { "type": "string", "enum": ["OPEN","ASSIGNED","INVESTIGATION","REVIEW","APPROVED","REJECTED","RESOLVED","REOPENED"] },
    "recipientUserIds": { "type": "array", "items": { "type": "string", "format": "uuid" } },
    "recipientTeamIds": { "type": "array", "items": { "type": "string", "format": "uuid" } }
  }
}
```

**Example:**
```json
{
  "eventId": "b2e1a4c0-1111-4a2b-9c3d-000000000012",
  "eventType": "CaseStatusChanged",
  "eventVersion": 1,
  "tenantId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "actorId": "9e1071ea-9a3b-4a2f-9e2e-1a2b3c4d5e6f",
  "resourceType": "CASE",
  "resourceId": "c1a2b3d4-0000-4000-8000-000000000042",
  "timestamp": "2026-09-08T11:00:00Z",
  "metadata": { "caseId": "c1a2b3d4-0000-4000-8000-000000000042", "previousStatus": "REVIEW", "newStatus": "REJECTED" }
}
```

---

### 4.4 `resolve.case.resolved` — `CaseResolved`
**Producer:** Case Management. **Consumers:** Notification (FR-NOT-02 — alerts creator + assignee, BR-07), Audit.

**Metadata schema:** `caseId` is required. `recipientUserIds` and
`recipientTeamIds` contain same-tenant assignees and owner; the creator is
included when the case is resolved. Notification expands team recipients and
excludes the actor.

**Example:**
```json
{
  "eventId": "b2e1a4c0-1111-4a2b-9c3d-000000000013",
  "eventType": "CaseResolved",
  "eventVersion": 1,
  "tenantId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "actorId": "9e1071ea-9a3b-4a2f-9e2e-1a2b3c4d5e6f",
  "resourceType": "CASE",
  "resourceId": "c1a2b3d4-0000-4000-8000-000000000042",
  "timestamp": "2026-09-08T15:00:00Z",
  "metadata": {
    "caseId": "c1a2b3d4-0000-4000-8000-000000000042",
    "recipientUserIds": ["9e1071ea-9a3b-4a2f-9e2e-1a2b3c4d5e6f"],
    "recipientTeamIds": []
  }
}
```

---

### 4.5 `resolve.task.created` — `TaskCreated`
**Producer:** Workflow. **Consumers:** Notification (assignment alert), Audit.

**Metadata schema (fixed — added `assignedToUserId`/`assignedToTeamId`, previously missing despite `kafka.md` stating Notification relies on the assignee being in this payload):**
```json
{
  "type": "object",
  "required": ["taskId", "caseId"],
  "properties": {
    "taskId": { "type": "string", "format": "uuid" },
    "caseId": { "type": "string", "format": "uuid" },
    "assignedToUserId": { "type": ["string", "null"], "format": "uuid" },
    "assignedToTeamId": { "type": ["string", "null"], "format": "uuid" },
    "recipientUserIds": { "type": "array", "items": { "type": "string", "format": "uuid" } }
  }
}
```

**Example:**
```json
{
  "eventId": "b2e1a4c0-1111-4a2b-9c3d-000000000014",
  "eventType": "TaskCreated",
  "eventVersion": 1,
  "tenantId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "actorId": null,
  "resourceType": "TASK",
  "resourceId": "d1e2f3a4-0000-4000-8000-000000000099",
  "timestamp": "2026-09-08T11:05:00Z",
  "metadata": {
    "taskId": "d1e2f3a4-0000-4000-8000-000000000099",
    "caseId": "c1a2b3d4-0000-4000-8000-000000000042",
    "assignedToUserId": "9e1071ea-9a3b-4a2f-9e2e-1a2b3c4d5e6f",
    "assignedToTeamId": null
  }
}
```
`actorId: null` here because this example is a workflow-rule-generated task (BR-06), not directly user-created.

---

### 4.6 `resolve.task.completed` — `TaskCompleted`
**Producer:** Workflow. **Consumers:** Audit only — Case Management checks task completion synchronously when gating a transition, not via this event.

**Metadata schema:**
```json
{
  "type": "object",
  "required": ["taskId", "caseId", "completedAt"],
  "properties": {
    "taskId": { "type": "string", "format": "uuid" },
    "caseId": { "type": "string", "format": "uuid" },
    "completedAt": { "type": "string", "format": "date-time" }
  }
}
```

**Example:**
```json
{
  "eventId": "b2e1a4c0-1111-4a2b-9c3d-000000000015",
  "eventType": "TaskCompleted",
  "eventVersion": 1,
  "tenantId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "actorId": "9e1071ea-9a3b-4a2f-9e2e-1a2b3c4d5e6f",
  "resourceType": "TASK",
  "resourceId": "d1e2f3a4-0000-4000-8000-000000000099",
  "timestamp": "2026-09-08T14:00:00Z",
  "metadata": { "taskId": "d1e2f3a4-0000-4000-8000-000000000099", "caseId": "c1a2b3d4-0000-4000-8000-000000000042", "completedAt": "2026-09-08T14:00:00Z" }
}
```

---

### 4.7 `resolve.document.uploaded` — `DocumentUploaded`
**Producer:** Document. **Consumers:** Audit, OCR Worker (Could-have), Metadata Processor, Search Indexer.

**Metadata schema:**
```json
{
  "type": "object",
  "required": ["documentId", "association", "storageKey"],
  "properties": {
    "documentId": { "type": "string", "format": "uuid" },
    "caseId": { "type": "string", "format": "uuid", "description": "Present for legacy case associations." },
    "association": {
      "type": "object",
      "required": ["resourceType", "resourceId"],
      "properties": {
        "resourceType": { "type": "string", "enum": ["document", "case", "case_task", "workflow_task", "workflow", "approval"] },
        "resourceId": { "type": "string", "format": "uuid" }
      }
    },
    "storageKey": { "type": "string", "description": "Opaque S3-compatible object key; documents/{tenant_id}/{document_id}/{object_id}" },
    "checksum": { "type": "string", "description": "SHA-256 checksum of the uploaded file." }
  }
}
```

**Example:**
```json
{
  "eventId": "b2e1a4c0-1111-4a2b-9c3d-000000000016",
  "eventType": "DocumentUploaded",
  "eventVersion": 1,
  "tenantId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "actorId": "9e1071ea-9a3b-4a2f-9e2e-1a2b3c4d5e6f",
  "resourceType": "DOCUMENT",
  "resourceId": "e1f2a3b4-0000-4000-8000-000000000077",
  "timestamp": "2026-09-08T12:00:00Z",
  "metadata": {
    "documentId": "e1f2a3b4-0000-4000-8000-000000000077",
    "caseId": "c1a2b3d4-0000-4000-8000-000000000042",
    "association": {
      "resourceType": "case",
      "resourceId": "c1a2b3d4-0000-4000-8000-000000000042"
    },
    "storageKey": "documents/3fa85f64-5717-4562-b3fc-2c963f66afa6/e1f2a3b4-0000-4000-8000-000000000077/8d62c61b-18de-47ba-9e2d-3d7920ed8404",
    "checksum": "a5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4"
  }
}
```

---

### 4.8 `resolve.approval.requested` — `ApprovalRequested`
**Producer:** Workflow. **Consumers:** Notification (FR-NOT-02 — "approval needed" alert), Audit.

**Metadata schema:**
```json
{
  "type": "object",
  "required": ["approvalId", "caseId"],
  "properties": {
    "approvalId": { "type": "string", "format": "uuid" },
    "caseId": { "type": "string", "format": "uuid" },
    "approverId": { "type": ["string", "null"], "format": "uuid", "description": "Null for role-based approvers." },
    "requiredRole": { "type": "string", "format": "uuid" },
    "requesterUserId": { "type": "string", "format": "uuid" },
    "reason": { "type": ["string", "null"] },
    "expiresAt": { "type": ["string", "null"], "format": "date-time" }
  }
}
```

**Example:**
```json
{
  "eventId": "b2e1a4c0-1111-4a2b-9c3d-000000000017",
  "eventType": "ApprovalRequested",
  "eventVersion": 1,
  "tenantId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "actorId": null,
  "resourceType": "APPROVAL",
  "resourceId": "f1a2b3c4-0000-4000-8000-000000000055",
  "timestamp": "2026-09-08T11:10:00Z",
  "metadata": { "approvalId": "f1a2b3c4-0000-4000-8000-000000000055", "caseId": "c1a2b3d4-0000-4000-8000-000000000042", "approverId": null }
}
```

---

### 4.9 `resolve.approval.completed` — `ApprovalCompleted`
**Producer:** Workflow. **Consumers:** Notification (requester decision/expiration alert), Audit.

**Metadata schema:**
```json
{
  "type": "object",
  "required": ["approvalId", "caseId", "decision"],
  "properties": {
    "approvalId": { "type": "string", "format": "uuid" },
    "caseId": { "type": "string", "format": "uuid" },
    "decision": { "type": "string", "enum": ["APPROVED", "REJECTED", "EXPIRED"] },
    "requesterUserId": { "type": "string", "format": "uuid", "description": "Decision notification recipient." },
    "approverId": { "type": ["string", "null"], "format": "uuid" },
    "requiredRole": { "type": "string", "format": "uuid" },
    "decisionNote": { "type": ["string", "null"] },
    "decidedAt": { "type": ["string", "null"], "format": "date-time" },
    "expiredAt": { "type": ["string", "null"], "format": "date-time" }
  }
}
```

**Example:**
```json
{
  "eventId": "b2e1a4c0-1111-4a2b-9c3d-000000000018",
  "eventType": "ApprovalCompleted",
  "eventVersion": 1,
  "tenantId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "actorId": "9e1071ea-9a3b-4a2f-9e2e-1a2b3c4d5e6f",
  "resourceType": "APPROVAL",
  "resourceId": "f1a2b3c4-0000-4000-8000-000000000055",
  "timestamp": "2026-09-08T13:00:00Z",
  "metadata": { "approvalId": "f1a2b3c4-0000-4000-8000-000000000055", "caseId": "c1a2b3d4-0000-4000-8000-000000000042", "decision": "APPROVED" }
}
```

---

### 4.10 `resolve.approval.changes_requested` — `ApprovalChangesRequested`
**Producer:** Workflow. **Consumers:** Notification (request submitters), Audit.

The approval remains open while the requester updates and resubmits. Feedback is
persisted with the approval and included in the event for notification/audit.

**Required metadata:** `approvalId`, `caseId`, `recipientUserIds`; optional `feedbackText`.

---

### 4.11 `resolve.document.scanned` — `DocumentScanned` *(new)*
**Producer:** Document Service's scan relay. **Consumers:** Audit.

The scan result and outbox row are committed in the same PostgreSQL transaction.
The event is routed to `resolve.document.scanned`; delivery is at-least-once,
and consumers deduplicate by `eventId`.

**Metadata schema:**
```json
{
  "type": "object",
  "required": ["documentId", "versionNumber", "checksum", "scanStatus"],
  "properties": {
    "documentId": { "type": "string", "format": "uuid" },
    "versionNumber": { "type": "integer", "minimum": 1 },
    "caseId": { "type": "string", "format": "uuid", "description": "Present when the document has a direct case association." },
    "checksum": { "type": "string", "description": "SHA-256 checksum of the scanned version." },
    "scanStatus": { "type": "string", "enum": ["CLEAN", "INFECTED", "FAILED"] },
    "scanResult": {
      "type": "object",
      "properties": {
        "signatures": { "type": "array", "items": { "type": "string" } }
      }
    }
  }
}
```

**Example:**
```json
{
  "eventId": "b2e1a4c0-1111-4a2b-9c3d-000000000020",
  "eventType": "DocumentScanned",
  "eventVersion": 1,
  "tenantId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "actorId": null,
  "resourceType": "DOCUMENT",
  "resourceId": "e1f2a3b4-0000-4000-8000-000000000077",
  "timestamp": "2026-09-08T12:01:30Z",
  "metadata": {
    "documentId": "e1f2a3b4-0000-4000-8000-000000000077",
    "caseId": "c1a2b3d4-0000-4000-8000-000000000042",
    "versionNumber": 1,
    "checksum": "a5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4",
    "scanStatus": "CLEAN",
    "scanResult": { "signatures": [] }
  }
}
```

### 4.11 Administrative identity events

Organization, User & Team, and RBAC persist administrative mutations and their
audit-outbox rows in the same service-database transaction, then relay to Kafka.
Organization uses MySQL; User & Team and RBAC use PostgreSQL. Their outboxes
use the common envelope and aggregate UUID as the Kafka key. They do not write
directly to the Audit Service database.

| Topic | Event | Resource | Required metadata |
| --- | --- | --- | --- |
| `resolve.organization.created` | `OrganizationCreated` | `ORGANIZATION` | `organizationId`, `name`, `slug` |
| `resolve.organization.updated` | `OrganizationUpdated` | `ORGANIZATION` | `organizationId`, non-empty `changedFields` |
| `resolve.organization.statuschanged` | `OrganizationStatusChanged` | `ORGANIZATION` | `organizationId`, `previousStatus`, `newStatus` |
| `resolve.organization.provisioningfailed` | `OrganizationProvisioningFailed` | `ORGANIZATION` | `organizationId` |
| `resolve.organization.membershipgranted` | `OrganizationMembershipGranted` | `ORGANIZATION` | `organizationId`, `principalUserId`, `profileUserId` |
| `resolve.organization.membershiprevoked` | `OrganizationMembershipRevoked` | `ORGANIZATION` | `organizationId`, `principalUserId` |
| `resolve.user.created` | `UserCreated` | `USER` | `userId`, canonical `status` |
| `resolve.user.updated` | `UserUpdated` | `USER` | `userId`, non-empty `changedFields` |
| `resolve.user.statuschanged` | `UserStatusChanged` | `USER` | `userId`, `previousStatus`, `newStatus` |
| `resolve.user.invitationrequested` | `UserInvitationRequested` | `USER` | `userId`, `deliveryStatus` |
| `resolve.user.roleassigned` | `UserRoleAssigned` | `USER` | `userId`, `roleId`, `isPrimary` |
| `resolve.user.rolerevoked` | `UserRoleRevoked` | `USER` | `userId`, `roleId`, `wasPrimary`, nullable `promotedRoleId` |
| `resolve.team.created` | `TeamCreated` | `TEAM` | `teamId`, `name` |
| `resolve.team.updated` | `TeamUpdated` | `TEAM` | `teamId`, non-empty `changedFields` |
| `resolve.team.archived` | `TeamArchived` | `TEAM` | `teamId`, `name`, `memberCount` |
| `resolve.team.memberadded` | `TeamMemberAdded` | `TEAM` | `teamId`, `userId`, `isPrimary` |
| `resolve.team.memberremoved` | `TeamMemberRemoved` | `TEAM` | `teamId`, `userId`, `wasPrimary` |

User statuses in these events are the canonical `ACTIVE`, `INACTIVE`, or
`SUSPENDED` values. Team archival sets status to `INACTIVE` and ends current
memberships without deleting team, user, role, or historical membership IDs.

### 4.12 Case update, archive, block, and unblock events

These Case Management events use `resourceType: "CASE"` and include the common
envelope. Their `metadata.caseId` is required; `CaseUpdated` also includes
`changedFields`. Block/unblock events include `recipientUserIds` and
`recipientTeamIds`, matching the case's current owner and assignees. They are
consumed by Audit; none creates a user notification.

| Topic | Event | Required metadata |
|---|---|---|
| `resolve.case.updated` | `CaseUpdated` | `caseId`, `changedFields` |
| `resolve.case.archived` | `CaseArchived` | `caseId` |
| `resolve.case.blocked` | `CaseBlocked` | `caseId`, `recipientUserIds`, `recipientTeamIds` |
| `resolve.case.unblocked` | `CaseUnblocked` | `caseId`, `recipientUserIds`, `recipientTeamIds` |

---

## 5. Delivery Semantics & Reliability

- **Delivery guarantee:** at-least-once (NFR-REL-02) — every consumer must be idempotent against redelivery (FR-EVT-04).
- **Consumer-side idempotency mechanism:** Workflow's `workflow_tasks.idempotency_key`, derived from the triggering `eventId`, with `UNIQUE(workflow_instance_id, idempotency_key)` (BR-16). Audit, Notification, Search Indexer, and the new document-pipeline workers should track processed `eventId`s per consumer and skip on replay — same shape, no dedicated table documented for them.
- **Ordering (resolved — §7 item 2):** partition key is `aggregate_id`/`resourceId`, never `outbox_events.id`.
- **Retry/backoff (resolved — was unspecified):** base delay 1s, ×2 multiplier, capped at 5 minutes, **5 attempts** before DLQ.
- **DLQ naming (resolved):** `{topic}.dlq`, e.g. `resolve.case.assigned.dlq`.
- **Core-path independence:** synchronous writes in Case Management, Workflow, Document, User & Team, and RBAC do not depend on Kafka being reachable (FR-EVT-09/NFR-REL-01) — an outage delays outbox publishing, not the underlying transaction.

---

## 6. Related Redis State (not Kafka, but adjacent)

| Key Pattern | Used by | Purpose |
|---|---|---|
| `lock:workflow:{case_id}` | Workflow consumer | Serializes rule evaluation for a case so redelivered/concurrent events don't double-fire an action (FR-RED-05, Could-have). |
| `idempotency:{idempotency_key}` | HTTP layer, not Kafka | Retried *client* requests, not redelivered *events* — kept separate from consumer idempotency above to avoid conflating the two mechanisms. |

---

## 7. Decisions (previously open — now resolved)

```text
[x] eventType casing → PascalCase, everywhere. SRS §8 and Schemas_High_Level §4.2's own
    SCREAMING_SNAKE_CASE example ("CASE_ASSIGNED") are documentation defects in the source
    docs, not a real alternative — every per-event contract and outbox_events.event_type
    example already committed to PascalCase ("CaseCreated", "ApprovalCompleted").

[x] Partition key mismatch → resolved to aggregate_id/resourceId, never outbox_events.id.
    outbox_events.id is unique per row and would scatter one case's events across
    partitions, defeating the per-aggregate ordering FR-EVT-08 asks for.

[x] resolve.task.created's metadata → assignedToUserId/assignedToTeamId added (§4.5),
    matching what kafka.md already claimed Notification relies on.

[x] DLQ topic naming → `{topic}.dlq`. Retry ceiling → 5 attempts before routing to DLQ.

[x] Outbox Publisher backoff params → base delay 1s, ×2 multiplier, cap 5 minutes,
    5 max attempts (aligned with the DLQ ceiling above).

[x] Virus Scanner Worker, OCR Worker, Metadata Processor, Search Indexer → added as real
    consumers per SRS §1.2, even though none is one of the 9 numbered service tasks in
    tasks.md. Virus Scanner Worker is implemented as Document Service's polling worker
    (it does not consume this upload topic); Metadata Processor may be folded into
    Document Service, OCR Worker as its own Could-have worker (FR-DOC-08), Search Indexer as its
    own Should-have worker (FR-SRCH-03).

[x] DocumentScanned event → added (§4.11). Document Service publishes it once a scan
    completes, so scan_status changes are observable as an event, not only a DB column.

[x] Notification consumes resolve.approval.completed for requester decision alerts.
    resolve.task.completed remains Audit-only; task-completion alerts are not currently
    part of the inbox contract.

[x] FR-NOT-02 also requires a notification when a case reaches REJECTED, not only
    RESOLVED. REJECTED is only ever emitted via resolve.case.statuschanged, which
    Notification previously didn't consume at all. Fixed: Notification now consumes
    resolve.case.statuschanged, filtered to newStatus == "REJECTED" (§4.3).

[ ] Still open: FR-SRCH-03 wants comment content indexed too, but no comment domain
    event exists in the frozen FR-EVT-01 catalog — Search Indexer currently has nothing
    to consume for comment content. Either add a CommentCreated event to the catalog, or
    have Search Indexer pull comments synchronously after a case event. Not resolved
    here since it requires expanding the event catalog itself, which is a Task 0 team
    decision, not a documentation fix.
```

---

## 8. Requirement Traceability

| Concern | Traces to |
|---|---|
| Event catalog (including DocumentScanned and Case lifecycle events) | FR-EVT-01 |
| Same-transaction outbox write | FR-EVT-02 |
| Reliable relay + backoff | FR-EVT-03 |
| Idempotent consumers | FR-EVT-04, BR-16 |
| DLQ routing | FR-EVT-05 |
| Versioned event schemas | FR-EVT-06 |
| Consumer groups per responsibility | FR-EVT-07 |
| Per-aggregate ordering | FR-EVT-08 |
| Core paths independent of Kafka | FR-EVT-09, NFR-REL-01 |
| Notification triggers (assignment/approval-request/resolution/**rejection**) | FR-NOT-01, FR-NOT-02, BR-07 |
| Idempotent rule execution | BR-16, `workflow_tasks.idempotency_key` |
| Virus scan gating downloads, scan-result event | BR-14 |
| OCR text extraction | FR-DOC-08 |
| Kafka-driven search indexing | FR-SRCH-03 |

---

*Compiled from `Resolve_Documentation/{kafka.md, General/Schemas_High_Level.md, General/SRS.md, tasks.md}`. All items in §7 are resolved except the last (comment indexing), which needs a Task 0 team decision to expand the event catalog before it can be closed here.*
