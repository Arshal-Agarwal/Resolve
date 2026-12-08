I have reviewed the complete `Backend_ImPLEMENTATION.md` document, including the existing service gaps, missing domain services, API requirements, security requirements, integration dependencies, implementation phases and validation matrix.

My recommendation is to divide this into **20 well-defined implementation tasks**.

The objective should be to make each task a reasonably self-contained development assignment that can be given individually to GitHub Copilot or another coding agent. Each task should have:

1. A clearly defined objective.
2. A limited implementation scope.
3. Explicit deliverables.
4. Its own testing and validation criteria.
5. A completion condition before moving forward.

Importantly, we should not divide the work simply by splitting the document into sections. We should divide it according to actual software engineering responsibilities and service boundaries.

# **1. Overall implementation strategy**

The document establishes one important architectural decision:

**We are completing the existing Resolve microservices architecture, not rewriting it.**

**Implementation scope**

# **6**

**Existing services**

Authentication, Organization, RBAC, User & Team, Document, Audit

# **3**

**New services**

Case Management, Workflow & Work Execution, Notification

# **20**

**Implementation tasks**

Independently testable development assignments

# **1**

**Final objective**

Fully functional, persistent, secure backend for resolve-web

## **2. Proposed 20-task breakdown**

I've divided the implementation into six logical phases.

## **Implementation roadmap**

1. **Phase 0 — Architecture and foundations**

   Tasks 1–2 · Establish contracts and infrastructure
2. **Phase 1 — Existing service hardening**

   Tasks 3–8 · Authentication, tenancy, RBAC and documents
3. **Phase 2 — Core business services**

   Tasks 9–13 · Cases, workflow definitions and execution
4. **Phase 3 — Supporting domain services**

   Tasks 14–17 · Approvals, documents, events, audit and notifications
5. **Phase 4 — Application integration**

   Tasks 18–19 · Search and dashboard aggregation
6. **Phase 5 — System validation**

   Task 20 · End-to-end testing, security and deployment readiness

### **Phase 0 — Architecture and foundations**

**Task 1: Backend Architecture, Contract and Dependency Finalization**

Foundation task

**Objective:** Establish a definitive implementation contract before making changes to individual services.

Scope:

- Inspect all existing microservices and their current implementations.
- Map every frontend feature to its responsible backend service.
- Finalize API ownership and inter-service communication.
- Resolve case status mapping between the SRS and frontend.
- Finalize workflow definition versus runtime ownership.
- Define task-template versus runtime-task relationships.
- Finalize document association types.
- Map frontend permissions to canonical backend permission codes.
- Standardize API response, pagination and error formats.

**Testing and validation:**

- Every frontend feature must have an identified service owner.
- Every UI-facing field must have a documented API mapping.
- No unresolved enum, ownership or authorization decisions.
- OpenAPI contracts must be internally consistent.
- Verify there are no conflicting API responsibilities.

**Deliverable:** Architecture and API contract specification.

**Task 2: Infrastructure, Environment and Service Configuration Standardization**

**Objective:** Establish a consistent environment for developing, running and testing all microservices.

Scope:

- Standardize environment variables and service configurations.
- Verify PostgreSQL, Redis and Kafka/Redpanda connectivity.
- Standardize service ports and internal service URLs.
- Verify Docker Compose configuration.
- Standardize health and readiness endpoints.
- Configure Kafka topics, partitions, retention and DLQ conventions.
- Establish migration and seed-data conventions.
- Ensure no service relies on hardcoded development credentials.

**Testing and validation:**

- Start dependencies from a clean environment.
- Verify every service can connect to its required dependencies.
- Test health and readiness endpoints.
- Verify migrations execute successfully.
- Verify Kafka producer/consumer connectivity.
- Confirm environment secrets are not exposed in frontend bundles.

**Deliverable:** Standardized local development and integration environment.

### **Phase 1 — Existing service hardening**

**Task 3: Authentication Service Integration and Session Security**

**Objective:** Replace prototype authentication with real server-authoritative authentication.

Scope:

- Integrate the existing Authentication Service with resolve-web.
- Implement real JWT/JWKS validation across services.
- Implement refresh-token rotation and logout revocation.
- Ensure token expiry and token-type validation.
- Integrate MFA challenges for enrolled users.
- Establish secure browser session handling.
- Implement invitation/password setup and password-reset delivery status.
- Remove the frontend's demo identity-switching mechanism from production behavior.

**Testing and validation:**

- Valid and invalid login.
- Expired and revoked token rejection.
- Refresh-token rotation.
- Logout invalidates the session.
- MFA challenge works for enrolled accounts.
- Inactive users cannot authenticate.
- Refresh credentials and secrets are never exposed to the browser.

**Deliverable:** Production-ready authentication integration.

**Task 4: Organization and Multi-Tenant Lifecycle Management**

**Objective:** Make organization management and tenant isolation functional across the platform.

Scope:

- Complete organization creation and management.
- Implement suspension and reactivation behavior.
- Establish first-tenant-administrator provisioning.
- Implement authenticated organization switching where authorized.
- Ensure organization suspension blocks authentication and writes.
- Propagate verified tenant identity to downstream services.
- Integrate organization lifecycle operations with audit events.

**Testing and validation:**

- Create and retrieve organizations.
- Suspend and reactivate organizations.
- Suspended tenants cannot perform protected operations.
- Tenant A cannot access Tenant B's data.
- Unauthorized organization switching is rejected.
- Organization changes generate audit events.

**Deliverable:** Functional multi-tenant organization management.

**Task 5: User and Team Management Completion**

**Objective:** Complete the User & Team Service integration with the frontend.

Scope:

- Implement user provisioning and invitation flow.
- Align active/disabled user statuses.
- Implement user role assignment integration.
- Complete team CRUD operations.
- Add team descriptions.
- Standardize team membership management.
- Resolve the single-team display versus multi-membership backend model.
- Handle user/team removal when active assignments exist.
- Audit all administrative changes.

**Testing and validation:**

- Create, retrieve, update and deactivate users.
- Test invitation and credential setup.
- Create and modify teams.
- Add and remove team members.
- Verify cross-tenant membership is rejected.
- Verify removing a user does not silently destroy historical assignments.

**Deliverable:** Complete user and team management backend.

**Task 6: RBAC Permission Catalogue and Role Management**

**Objective:** Align backend RBAC with the complete Resolve frontend permission model.

Scope:

- Add missing permission groups and canonical permission codes.
- Map frontend permission identifiers to backend permissions.
- Implement the nine prototype role mappings.
- Support custom role creation and modification.
- Implement user-role assignment and revocation.
- Ensure effective permissions are available in session/bootstrap responses.
- Implement Redis permission-cache invalidation.
- Prevent accidental removal of the last tenant administrator.

**Testing and validation:**

- Test every frontend action against its mapped permission.
- Create and update custom roles.
- Assign and revoke roles.
- Verify permission-cache invalidation.
- Verify system-role restrictions.
- Verify unauthorized role modifications are rejected.
- Verify last-administrator recovery protections.

**Deliverable:** Complete and contract-aligned RBAC system.

**Task 7: Centralized Authorization and Record-Level Access Enforcement**

Critical security task

**Objective:** Implement server-side authorization beyond simple role and permission checks.

This is particularly important because the current prototype allows users to see and interact with other users' cases, tasks and approvals.

Scope:

- Implement reusable authorization middleware/policy mechanisms.
- Enforce tenant-level isolation.
- Implement creator-based access.
- Implement assigned-user access.
- Implement assigned-team and role-based access.
- Implement documented related-resource access.
- Implement administrative and auditor exceptions.
- Enforce authorization on list, detail, update, delete, search and download endpoints.
- Apply parent-case visibility to related tasks, approvals and documents.

**Testing and validation:**

Create at least three test identities:

| User   | Relationship         |
| ------ | -------------------- |
| User A | Case creator         |
| User B | Assigned team member |
| User C | Unrelated user       |

Verify:

- User A can access their case.
- User B can access the case according to the assignment policy.
- User C cannot access the case.
- Direct API ID manipulation does not bypass access controls.
- Cross-tenant requests are rejected.
- Unauthorized downloads are rejected.
- Dashboard counts and search results do not leak inaccessible records.

**Deliverable:** Reusable, fail-closed record-level authorization enforcement.

**Task 8: Document Service Security and Authorization Integration**

**Objective:** Remove the existing fake authorization and dependency adapters from the Document Service.

Scope:

- Replace fake JWT validation.
- Replace the always-allow permission adapter.
- Replace the always-existing case adapter.
- Integrate real JWKS and revocation validation.
- Integrate RBAC permission checks.
- Integrate Case and other relevant service ownership checks.
- Implement tenant and record-level authorization.
- Secure signed URL generation.
- Ensure document operations respect parent-resource permissions.

**Testing and validation:**

- Valid JWT allows authorized operations.
- Invalid JWT is rejected.
- Unauthorized document access is rejected.
- Nonexistent parent cases are rejected.
- Cross-tenant attachments are rejected.
- Signed download URLs cannot be generated for inaccessible documents.
- Verify all allow-all stubs are removed.

**Deliverable:** Secure Document Service authorization integration.

### **Phase 2 — Core business services**

**Task 9: Case Management Service — Core Data and CRUD**

New microservice

**Objective:** Implement the missing Case Management Service.

Scope:

- Create independent PostgreSQL schema.
- Implement case creation and retrieval.
- Implement case listing, filtering and searching.
- Implement case editing.
- Implement case archiving.
- Implement stable case references.
- Store tenant, creator, owner, assignee and workflow identifiers.
- Implement optimistic locking and idempotency.
- Implement case history data structures.

**Testing and validation:**

- Create and retrieve cases.
- Verify unique case references.
- Verify tenant-scoped listing.
- Test filters and sorting.
- Test duplicate create requests.
- Test concurrent updates and `409 Conflict`.
- Verify archived cases retain their historical data.

**Deliverable:** Runnable Case Management Service with persistent case CRUD.

**Task 10: Case Assignment, Comments and Lifecycle Management**

**Objective:** Implement the remaining case-level operational functionality.

Scope:

- Implement user/team/role assignments.
- Implement assignment and reassignment history.
- Implement case comments and threaded replies.
- Implement status transitions.
- Implement conviction notes.
- Implement status history.
- Implement the UI-compatible four-status model.
- Implement the workflow-stage advancement coordination interface.

**Testing and validation:**

- Assign and reassign cases.
- Verify assignment history.
- Add comments and replies.
- Reject cross-case comment parents.
- Verify invalid case transitions are rejected.
- Require conviction notes for stage advancement.
- Verify unauthorized users cannot modify cases.
- Verify status history is persisted.

**Deliverable:** Fully operational case lifecycle API.

**Task 11: Workflow Definition and Version Management**

New microservice

**Objective:** Implement persistent workflow definitions and the workflow builder backend.

Scope:

- Create Workflow Service schema.
- Implement workflow CRUD.
- Implement draft, active and archived states.
- Implement workflow stages.
- Implement nested task and approval nodes.
- Support stage/node ordering and reordering.
- Support node editing and deletion.
- Implement parent-child relationships.
- Introduce immutable workflow versions for active instances.
- Ensure deleting workflows does not delete associated cases or shared files.

**Testing and validation:**

- Create and edit workflows.
- Create, reorder and delete stages.
- Create nested task/approval nodes.
- Reject invalid parent references.
- Reject cyclic node relationships.
- Verify workflow versions remain immutable for existing instances.
- Verify archiving does not break existing cases.

**Deliverable:** Persistent workflow definition engine.

**Task 12: Workflow Runtime and Task Execution Engine**

**Objective:** Implement task management and runtime execution independently of workflow template definitions.

Scope:

- Implement workflow instances linked to cases.
- Implement runtime task creation.
- Implement independent case tasks.
- Implement task assignment to users and teams.
- Implement task status and priority.
- Implement dependencies between tasks.
- Implement due dates and completion timestamps.
- Implement required-for-stage conditions.
- Link runtime tasks to workflow template nodes.
- Implement task completion and deletion policies.

**Testing and validation:**

- Create and retrieve tasks.
- Update assignments and statuses.
- Verify dependencies.
- Reject cyclic dependencies.
- Reject cross-case dependencies.
- Verify completion timestamps.
- Verify required tasks block stage advancement.
- Verify template changes do not silently modify existing runtime tasks.

**Deliverable:** Persistent task and workflow runtime engine.

**Task 13: Workflow Progression and Cross-Service Gate Coordination**

**Objective:** Implement the actual workflow execution rules connecting Case Management and Workflow services.

Scope:

- Implement stage advancement.
- Implement current-stage validation.
- Verify required task completion.
- Verify approval gate completion.
- Implement synchronous eligibility checks.
- Coordinate stage advancement across the Case and Workflow services.
- Introduce operation IDs and idempotent retries.
- Implement conflict handling and reconciliation.
- Prevent bypassing business rules through direct API calls.

**Testing and validation:**

- Advance an eligible workflow.
- Attempt advancement with incomplete required tasks.
- Attempt advancement with pending approvals.
- Attempt advancement with rejected approvals.
- Test repeated advancement requests.
- Test concurrent advancement attempts.
- Simulate Workflow Service unavailability.
- Verify the case and workflow runtime cannot silently diverge.

**Deliverable:** Server-enforced workflow progression engine.

### **Phase 3 — Supporting domain services**

**Task 14: Approval Lifecycle Management**

**Objective:** Implement the complete approval lifecycle inside Workflow & Work Execution.

Scope:

- Implement approval creation and retrieval.
- Implement requester and approver assignments.
- Support user- and role-based approvers.
- Implement approval reasons.
- Implement approve and reject operations.
- Implement decision notes.
- Implement expiration handling.
- Implement one-time decisions and idempotency.
- Connect approval nodes to workflow instances.
- Emit approval lifecycle events.

**Testing and validation:**

- Create and retrieve approvals.
- Approve and reject valid requests.
- Reject unauthorized approvers.
- Reject duplicate decisions.
- Verify expired approvals cannot be decided.
- Verify pending approvals block stage advancement.
- Verify decisions generate audit/outbox events.

**Deliverable:** Complete approval management API.

**Task 15: Document Association, Library and Attachment Management**

**Objective:** Extend the existing Document Service to support every attachment context in Resolve.

Scope:

- Implement generic document associations.
- Support document, case, case_task, workflow_task, workflow and approval associations.
- Introduce normalized association storage.
- Implement document library listing.
- Implement association-aware search and filtering.
- Support upload, preview, download and unlink operations.
- Implement soft deletion/archive.
- Implement safe shared-file handling.
- Preserve S3 storage, checksums and document versions.

**Testing and validation:**

- Upload documents to all six association contexts.
- Retrieve documents by association.
- Verify cross-tenant associations are rejected.
- Unlink one association without deleting shared binaries.
- Verify archived documents cannot be downloaded.
- Verify document versions and checksums.
- Test duplicate upload retries.

**Deliverable:** Generic document and attachment management system.

**Task 16: Document Scanning and Security Lifecycle**

**Objective:** Complete the virus scanning and document security pipeline.

Scope:

- Integrate ClamAV or the selected scanning engine.
- Implement scan worker execution.
- Persist scan results.
- Implement scan lifecycle states.
- Publish `DocumentScanned` events.
- Implement scan-gated downloads.
- Handle scanner failures and retries.
- Implement failed/infected document handling.

**Testing and validation:**

- Test pending-to-clean transition.
- Test infected document detection.
- Test scanner failure.
- Verify infected files cannot be downloaded.
- Verify pending files cannot be downloaded.
- Verify scan results survive service restart.
- Verify event delivery and duplicate handling.

**Deliverable:** Operational document security and scanning pipeline.

**Task 17: Event-Driven Integration, Audit Service and Notification Service**

Integration-heavy task

**Objective:** Establish reliable asynchronous event communication and complete the audit and notification functionality.

This task contains three closely related responsibilities, but each must be implemented and tested as an independently verifiable module.

**A. Event infrastructure and outbox integration**

- Implement transactional outbox publishers.
- Integrate event producers with all relevant business services.
- Implement idempotent event consumption.
- Implement retries and DLQs.
- Standardize event schemas and metadata.

**B. Audit Service completion**

- Connect business-service events to Audit.
- Replace the unavailable authorization adapter.
- Implement `AUDIT_READ`.
- Implement global audit search.
- Implement actor/action/details/resource filtering.
- Implement per-case activity timeline.
- Preserve append-only audit records.

**C. Notification Service implementation**

- Create the missing Notification Service.
- Implement persistent user inbox.
- Consume relevant Kafka events.
- Implement unread/read states.
- Implement mark-one-read and read-all.
- Implement event deduplication.
- Integrate with the existing notification dropdown.

**Testing and validation:**

| Component     | Validation                                                          |
| ------------- | ------------------------------------------------------------------- |
| Outbox        | DB write and event publication remain reliable during Kafka outages |
| Consumer      | Duplicate events do not produce duplicate effects                   |
| Audit         | Every significant mutation creates the expected immutable record    |
| Audit RBAC    | Unauthorized users cannot read audit records                        |
| Timeline      | Case-specific activity is correctly ordered                         |
| Notifications | Correct recipients receive notifications                            |
| Read state    | Read/unread state persists after restart                            |
| Reliability   | Failed deliveries retry without duplicating records                 |

**Deliverable:** Reliable event integration, operational audit and persistent notification systems.

### **Phase 4 — Application integration**

**Task 18: Global Search and API Composition Layer**

**Objective:** Provide a unified search experience across all Resolve domains.

Scope:

- Implement cross-service search.
- Search cases, workflows, tasks, users, teams and roles.
- Introduce a unified search response contract.
- Implement server-side aggregation/fan-out.
- Enforce tenant and record-level access.
- Support ranking and result limits.
- Prevent browser-side retrieval of unbounded datasets.
- Handle unavailable downstream services gracefully.

**Testing and validation:**

- Search each supported entity type.
- Verify unified response format.
- Verify inaccessible records never appear.
- Verify cross-tenant searches are blocked.
- Verify maximum result limits.
- Verify unavailable downstream services do not cause misleading results.
- Verify pagination does not silently omit accessible records.

**Deliverable:** Unified, authorized global search API.

**Task 19: Dashboard Aggregation and Service Health Integration**

**Objective:** Replace all seeded dashboard data with live backend information.

Scope:

- Implement dashboard summary endpoint.
- Aggregate case counts and status distribution.
- Aggregate priority distribution.
- Retrieve active workflows and users.
- Aggregate pending approvals.
- Aggregate document and scanning counts.
- Retrieve unread notification counts.
- Retrieve recent cases and activity.
- Replace hardcoded service-status cards with real health/readiness information.
- Enforce authorization during aggregation.

**Testing and validation:**

- Compare dashboard counts with actual database records.
- Verify counts respect record-level access.
- Verify tenant-specific aggregation.
- Verify notification counts.
- Verify unavailable services are not displayed as operational.
- Verify service-health endpoints reflect dependency failures.
- Verify dashboard responses do not leak internal infrastructure details.

**Deliverable:** Fully dynamic dashboard and service-health APIs.

### **Phase 5 — System-wide validation**

**Task 20: End-to-End Integration, Security, Reliability and Deployment Readiness**

Final acceptance task

**Objective:** Validate the complete backend as one integrated enterprise application.

Scope:

- Integrate all service APIs with the existing resolve-web frontend.
- Verify all UI features use persistent server-side data.
- Remove remaining prototype-only data dependencies.
- Validate all cross-service API contracts.
- Verify authorization across every endpoint.
- Test concurrent operations.
- Test event failures and recovery.
- Test migrations from a clean environment.
- Validate logging and secret redaction.
- Perform load and security testing.
- Prepare deployment documentation.

**Testing and validation:**

| Testing category | Acceptance criteria                                      |
| ---------------- | -------------------------------------------------------- |
| Functional       | All major frontend features operate through backend APIs |
| Persistence      | Data survives service restarts                           |
| Authentication   | Real sessions and token validation work                  |
| RBAC             | Unauthorized operations are denied                       |
| Record access    | Users only access permitted records                      |
| Multi-tenancy    | No cross-tenant data leakage                             |
| Workflow         | Tasks and approval gates cannot be bypassed              |
| Documents        | Upload, scan, preview and download work securely         |
| Audit            | Significant actions are recorded                         |
| Notifications    | Event-driven notifications persist                       |
| Reliability      | Retries, idempotency and failure handling work           |
| Deployment       | Clean checkout can build, migrate and start services     |

**Deliverable:** Backend-functional Resolve application with a validated integration and deployment report.

# **3. Task dependency map**

Although each task has its own testing and deliverable, some tasks naturally depend on earlier work. We should respect these dependencies instead of allowing agents to implement conflicting assumptions.

Arrows indicate the recommended implementation dependency, not necessarily a strict restriction on parallel development.

## **Dependency overview**

**Foundation**

1\. Architecture and contracts → 2. Infrastructure

**Security foundation**

3\. Authentication → 4. Organization → 5. User & Team → 6. RBAC → 7. Record-level authorization

**Core domain**

9. Case CRUD → 10. Case lifecycle
10. Workflow definitions → 12. Task runtime → 13. Workflow progression
11. Approvals integrate with workflow progression

**Supporting services**

8, 15, 16. Document security, associations and scanning

17\. Events, audit and notifications

**Application integration**

18\. Global search → 19. Dashboard aggregation → 20. System validation

Note that Tasks 8, 15 and 16 are different stages of Document Service completion. Similarly, Task 17 should have separate implementation and acceptance checks for event infrastructure, Audit and Notification.

# **4. How I recommend executing these tasks**

There is one important consideration: we should not give all 20 tasks to GitHub Copilot simultaneously.

That would introduce problems such as:

- Different agents creating conflicting API contracts.
- Multiple agents modifying the same shared middleware.
- Inconsistent permission names.
- Duplicate database migrations.
- Incompatible event schemas.
- Services expecting APIs that have not yet been implemented.

Instead, use a controlled implementation process.

| Execution batch | Tasks | Execution strategy                                                                                                  |
| --------------- | ----- | ------------------------------------------------------------------------------------------------------------------- |
| Batch 1         | 1–2   | Sequential                                                                                                          |
| Batch 2         | 3–8   | Controlled parallelization after contracts and security interfaces are agreed                                       |
| Batch 3         | 9–10  | Sequential                                                                                                          |
| Batch 4         | 11–14 | Sequential within dependencies; parallelize independent definition/runtime/approval work after contracts are frozen |
| Batch 5         | 15–17 | Controlled parallelization                                                                                          |
| Batch 6         | 18–19 | Sequential/integration                                                                                              |
| Batch 7         | 20    | Final system-wide validation                                                                                        |

## **5. Mandatory completion protocol for every task**

I strongly recommend that we use the same completion protocol for all 20 assignments.

Each task should produce:

1. **Implementation report:** What was implemented and which files were modified.
2. **Gap report:** What remains incomplete and why.
3. **Unit tests:** Tests for individual business logic components.
4. **Integration tests:** Tests involving databases and dependent services.
5. **Negative tests:** Invalid inputs, unauthorized requests and failure scenarios.
6. **API validation:** Confirm actual API behavior against OpenAPI contracts.
7. **Regression tests:** Confirm existing functionality has not broken.
8. **Execution evidence:** Actual test commands and their results.

A task should not be considered complete just because the code has been written.

**Task acceptance checklist**

- Implementation completed
- Database migrations verified
- API contracts verified
- Unit tests passed
- Integration tests passed
- Negative/security tests passed
- Existing functionality regression-tested
- No unresolved critical issues
- Completion report produced

# **6. My architectural recommendations before implementation**

There are four areas I would pay particular attention to.

**1. Record-level authorization must be foundational.**

Task 7 is not an optional enhancement. Every new service must implement record-level authorization from the beginning. Otherwise, we will end up retrofitting security across all the endpoints later.

**2. Keep Case and Workflow ownership separate.**

Case Management should own case status and assignment. Workflow should own workflow definitions, runtime, tasks and approvals. Stage advancement must coordinate between these services without pretending that a distributed database transaction exists.

**3. Document associations must be independent of physical files.**

A document may be attached to multiple entities. Removing one association must never accidentally delete the underlying shared binary.

**4. Event-driven operations must be reliable.**

Use transactional outboxes, idempotent consumers, retries and DLQs. Do not make core database writes depend on Kafka being immediately available.

These recommendations follow the architecture and constraints established in the uploaded implementation plan.&#x20;

Backend_ImPLEMENTATION.md



# **7. Final proposed task inventory**

For convenient tracking, here is the complete list in one place.

| #  | Task                                   | Primary outcome                    |
| -- | -------------------------------------- | ---------------------------------- |
| 1  | Architecture and Contract Finalization | Frozen API and ownership contracts |
| 2  | Infrastructure Standardization         | Consistent development environment |
| 3  | Authentication Integration             | Secure real authentication         |
| 4  | Organization Management                | Multi-tenant lifecycle             |
| 5  | User and Team Management               | Complete user/team operations      |
| 6  | RBAC Permission Management             | Complete permission model          |
| 7  | Record-Level Authorization             | Secure record access               |
| 8  | Document Security Integration          | Real document authorization        |
| 9  | Case Management Core                   | Persistent case CRUD               |
| 10 | Case Lifecycle Management              | Assignments, comments, transitions |
| 11 | Workflow Definition Management         | Persistent workflow builder        |
| 12 | Task Execution Engine                  | Runtime tasks and dependencies     |
| 13 | Workflow Progression Engine            | Server-enforced workflow gates     |
| 14 | Approval Lifecycle                     | Approval management                |
| 15 | Document Associations                  | Generic attachments and library    |
| 16 | Document Scanning                      | Virus scanning and download gates  |
| 17 | Events, Audit and Notifications        | Reliable event-driven integration  |
| 18 | Global Search                          | Unified search                     |
| 19 | Dashboard and Health                   | Live dashboard aggregation         |
| 20 | System Integration and Validation      | End-to-end production readiness    |

**My recommendation:** Freeze this 20-task breakdown as our master implementation roadmap. We should execute each task individually, review its implementation report and test results, resolve issues, and only then mark it complete.

The next logical step is to start with **Task 1**, where we establish the exact contracts, service boundaries and dependency requirements that all subsequent implementation tasks must follow.