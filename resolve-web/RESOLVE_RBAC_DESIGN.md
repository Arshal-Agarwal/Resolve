# Resolve RBAC Foundation Design

## Scope

This is a frontend-only demo authorization model. It does not connect to authentication, RBAC, organization or user backend services. The existing password gate remains intact, and demo identity switching is stored in browser session storage.

## Roles and responsibilities

| Role                         | Responsibilities                                    | Scope                              | Read                                             | Create/Edit/Delete                               | Assign/Approve                           |
| ---------------------------- | --------------------------------------------------- | ---------------------------------- | ------------------------------------------------ | ------------------------------------------------ | ---------------------------------------- |
| Platform Super Administrator | Platform-wide administration and oversight          | Platform                           | All modules and organizations                    | All permitted operations                         | Role, case, team and approval operations |
| Organization Administrator   | Tenant users, teams, roles and operational data     | Organization/team                  | Organization records                             | User, role, case and workflow operations         | Assign within organization               |
| Security Operations Analyst  | Investigate assigned security cases and evidence    | Organization/team/assigned         | Assigned cases, tasks, workflows and documents   | Update cases/tasks and upload evidence           | No administrative assignment             |
| Case Manager                 | Create and manage operational cases                 | Organization/team/assigned/related | Cases, tasks and approvals                       | Create/edit/delete tasks and cases               | Assign cases and related work            |
| Workflow Manager             | Define and maintain workflow structures             | Organization/related               | Workflows and related cases/tasks                | Create/edit/manage workflows                     | Assign workflow tasks                    |
| Approval Manager             | Decide assigned approval requests                   | Organization/assigned/related      | Assigned approvals and supporting documents      | No operational record editing                    | Approve/reject                           |
| Compliance Analyst           | Review compliance cases and evidence                | Organization/team/assigned/related | Compliance cases, tasks, workflows and documents | Permitted case/task updates and evidence uploads | No approval administration               |
| Auditor                      | Independent read-only oversight                     | Organization/team/related          | Cases, tasks, workflows, documents and audit     | No writes                                        | None                                     |
| Standard Employee            | Limited self-service and explicitly related records | Self/related                       | Permitted self/related records                   | No administrative writes                         | None                                     |

## Permission catalogue

Central permissions use dotted names such as `cases.view`, `cases.assign`, `case_tasks.edit`, `workflows.manage`, `approvals.approve`, `documents.download`, and `audit.view`.

Permission groups:

- Dashboard
- Organizations: view/create/edit/delete
- Users: view/create/edit/delete
- Roles: view/manage
- Cases: view/create/edit/assign/delete
- Case tasks: view/create/edit/delete
- Workflows: view/create/edit/manage
- Approvals: view/approve/reject
- Documents: view/upload/download/delete
- Audit and security: view

Unknown permissions are denied by default.

## Data scopes

1. **Platform**: all organizations.
2. **Organization**: records belonging to the current user's organization.
3. **Team**: records assigned to the current team.
4. **Assigned**: records assigned to the current user or role.
5. **Related**: explicitly connected workflow/case/document/approval records.
6. **Self**: records requested or created by the current user.

Policy precedence:

1. Require an active demo user.
2. Require at least one valid assigned role.
3. Require the requested permission.
4. Validate organization scope.
5. Apply explicit role/user/team/created-by assignment.
6. Missing or invalid relationships deny access.

## Central architecture

- `src/auth/types/auth.types.ts`: permission, role and scope types.
- `src/auth/config/permissions.config.ts`: permission catalogue.
- `src/auth/config/roles.config.ts`: role definitions and effective permissions.
- `src/auth/policies/accessPolicies.ts`: snapshot contract for relationship-aware policy checks.
- `src/auth/services/authorizationService.ts`: centralized permission and record-access methods.
- `src/auth/context/AuthContext.tsx`: current demo user, effective roles and reusable checks.
- `src/auth/hooks/usePermissions.ts`: permission hook.
- `src/auth/components/PermissionGate.tsx`: declarative permission rendering.
- `src/auth/components/DemoUserSwitcher.tsx`: DEMO MODE identity switcher.

## Demo identities

| Identity       | Email                       | Role                         | Organization              |
| -------------- | --------------------------- | ---------------------------- | ------------------------- |
| Ananya Sharma  | ananya.sharma@resolve.demo  | Platform Super Administrator | Apex Financial Services   |
| Rohan Mehta    | rohan.mehta@resolve.demo    | Organization Administrator   | Apex Financial Services   |
| Priya Nair     | priya.nair@resolve.demo     | Security Operations Analyst  | Apex Financial Services   |
| Arjun Deshmukh | arjun.deshmukh@resolve.demo | Case Manager                 | Apex Financial Services   |
| Neha Kulkarni  | neha.kulkarni@resolve.demo  | Approval Manager             | Meridian Healthcare Group |
| Karan Malhotra | karan.malhotra@resolve.demo | Auditor                      | Meridian Healthcare Group |
| Ishita Rao     | ishita.rao@resolve.demo     | Standard Employee            | Apex Financial Services   |

The existing login password remains `Resolve@2026`; the login username is Ananya Sharma's demo email.

## Policy relationships

- Cases check organization, assigned user, assigned team, assigned role and creator fields.
- Tasks require parent-case access and then apply task user/role assignments.
- Workflows require workflow permission and organization scope.
- Approvals require assigned approver user or approval role and organization scope.
- Documents require document permission, organization scope and parent-case visibility.

The existing prototype seed also contains stable organization, team, role, user, workflow, case and task assignment fields to support these checks.

## Task 2 enforcement

The application now filters navigation and search results through the authorization context. Direct case/workflow routes and module routes use centralized permission checks. Case, task, workflow, approval, document and audit listings are filtered by accessible records. Create/edit/delete/approve/reject/upload/download controls check permissions before execution. File access is checked against its attachment relationship before preview or download. Demo user switching recalculates the authorization context and redirects to the permitted dashboard.

## Record-level ownership enforcement

Record access now requires creator, direct-assignment, role-assignment, team-assignment, explicit-relation or documented administrative/oversight access in addition to organization and module permissions. Missing ownership metadata denies access for ordinary users. Parent case access is required for tasks and case documents. Workflow access may be granted by an explicit related case for the documented relationship exception. Approval access requires requester/approver/role/oversight relationships.

## Known limitations

- Enforcement is foundational and has not yet been applied broadly to every action button and route.
- Demo role assignments and state use browser local/session storage.
- The password gate remains a demonstration mechanism, not production authentication.
- Backend authorization must eventually repeat these checks and fail closed.
