This page is a concise producer/consumer overview. The canonical versioned
schemas, metadata, delivery behavior, and current topic list are in
[`Contracts/kafka.md`](./Contracts/kafka.md).

## Topic Ownership

**Topic creation itself belongs to Task 1 (Shared Infrastructure)** — provisioning topics, setting partition counts, and configuring DLQs is a one-time setup step done by the team together, not something each service owner does independently. Once topics exist, each service's *producer* code is responsible for that topic's schema staying correct (per the Task 0 contract).

## Producer → Consumer Map

| Topic | Producer (writes to it) | Consumer(s) (read from it) | Why they need it |
|---|---|---|---|
| `resolve.case.created` | Case Management (Task 6) | Audit (Task 9) | Audit trail entry |
| `resolve.case.updated` | Case Management | Audit | Case profile-change trail |
| `resolve.case.assigned` | Case Management (Task 6) | Workflow (Task 7), Notification (Task 10), Audit (Task 9) | Workflow: may trigger rules on assignment. Notification: "case assigned" alert (FR-NOT-01). Audit: trail entry |
| `resolve.case.statuschanged` | Case Management (Task 6) | Workflow (Task 7), Notification (rejections only), Audit (Task 9) | Workflow: main rule trigger. Notification alerts when status becomes `REJECTED`; Audit records the transition |
| `resolve.case.resolved` | Case Management (Task 6) | Notification (Task 10), Audit (Task 9) | Notification: "case resolved" alert to creator/assignee (FR-NOT-02). Audit: trail entry |
| `resolve.case.archived` | Case Management | Audit | Archive trail |
| `resolve.case.blocked` | Case Management | Audit | Block trail |
| `resolve.case.unblocked` | Case Management | Audit | Unblock trail |
| `resolve.task.created` | Workflow (Task 7) | Notification (Task 10), Audit (Task 9) | Notification: task-assignment alert, since there's no separate `task.assigned` topic — assignee is carried in this event's payload. Audit: trail entry |
| `resolve.task.completed` | Workflow (Task 7) | Audit (Task 9) | Trail entry only — Case Management checks task completion via a **synchronous** call, not this event, since it needs the answer immediately during a transition, not eventually |
| `resolve.document.uploaded` | Document (Task 8) | Audit (Task 9) | Trail entry. *(Not in the current 9-service list, but worth flagging: your SRS also names a Virus Scanner Worker as a consumer of this exact event — if you want async virus scanning, that's a 10th consumer to add, either as its own tiny service or a worker inside Document Service)* |
| `resolve.approval.requested` | Workflow (Task 7) | Notification (Task 10), Audit (Task 9) | Notification: "approval needed" alert (FR-NOT-02). Audit: trail entry |
| `resolve.approval.completed` | Workflow (Task 7) | Notification, Audit (Task 9) | Notification alerts the requester when the approval is decided or expires; Audit records the decision. Case Management still checks gates synchronously. |

## The Pattern, Simplified

- **Producers:** Organization, User & Team, RBAC, Case Management, Workflow, and Document. Administrative identity changes use service-local transactional outboxes.
- **Consumers:**
  - **Audit subscribes to literally everything** — every topic above lists it. That's the "universal subscriber" shape from before.
  - **Notification subscribes selectively** — case assignment/rejection/resolution, task assignment, and approval request/decision events.
  - **Workflow is the one service that's both** — it produces its own events (task/approval) *and* consumes `case.*` to know when to evaluate rules.
  - **Authentication** has no Kafka involvement. Organization, User & Team, and RBAC publish administrative audit events.

One thing worth deciding explicitly in Task 0 rather than leaving implicit: whether `resolve.task.completed` and `resolve.approval.completed` staying **Audit-only** is intentional, or whether you actually want Notification to alert on those too (e.g., "your approval request was approved/rejected" is a pretty natural notification most tools send, even though the current FR-NOT items don't strictly require it).