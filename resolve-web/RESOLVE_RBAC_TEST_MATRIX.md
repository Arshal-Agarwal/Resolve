# Resolve RBAC Enforcement Test Matrix

## Demo users

| User           | Role                         | Organization              |
| -------------- | ---------------------------- | ------------------------- |
| Ananya Sharma  | Platform Super Administrator | Apex Financial Services   |
| Rohan Mehta    | Organization Administrator   | Apex Financial Services   |
| Priya Nair     | Security Operations Analyst  | Apex Financial Services   |
| Arjun Deshmukh | Case Manager                 | Apex Financial Services   |
| Neha Kulkarni  | Approval Manager             | Apex Financial Services   |
| Karan Malhotra | Auditor                      | Meridian Healthcare Group |
| Ishita Rao     | Standard Employee            | Apex Financial Services   |

## Implemented module visibility

| Module                  | Platform Admin                 | Org Admin                 | Security Analyst      | Case Manager          | Approval Manager              | Auditor              | Standard       |
| ----------------------- | ------------------------------ | ------------------------- | --------------------- | --------------------- | ----------------------------- | -------------------- | -------------- |
| Dashboard               | Yes                            | Yes                       | Yes                   | Yes                   | Yes                           | Yes                  | Yes            |
| Cases                   | Platform-wide                  | Organization              | Assigned/related      | Organization/assigned | Related                       | Read-only permitted  | Limited        |
| Tasks                   | Platform-wide                  | Organization              | Assigned/parent-case  | Assigned/parent-case  | Related                       | Read-only            | Limited        |
| Workflows               | Platform-wide                  | Organization              | Permitted scope       | Permitted scope       | Related                       | Read-only            | Restricted     |
| Approvals               | Platform-wide                  | Organization              | View if related       | View if related       | Assigned only                 | Read-only permitted  | Usually denied |
| Documents               | Platform-wide                  | Organization              | Parent-case permitted | Parent-case permitted | Approval permitted            | Read-only permitted  | Related only   |
| Organization/User/Teams | Platform or organization scope | Organization scope        | Denied                | Denied                | Denied                        | Denied               | Denied         |
| Roles                   | Platform manage                | View-only where permitted | Denied                | Denied                | Denied                        | Denied               | Denied         |
| Audit                   | Platform                       | Organization scope        | Relevant case events  | Relevant case events  | Relevant approval/case events | Permitted audit read | Denied         |

## Automated policy tests

Command: `npm run test:rbac`

Results: **9 passed**

Covered:

- Security analyst access to an assigned case.
- Standard employee denial for restricted cases.
- Super administrator platform-wide access.
- Approval assigned-user access and unrelated denial.
- Auditor read-only permission behavior.
- Task inheritance from parent-case access.
- Missing user/unknown permission default denial.
- Creator access.
- Missing ownership metadata deny-by-default.

## Manual role scenarios

| Scenario                                 | Status                                                 |
| ---------------------------------------- | ------------------------------------------------------ |
| Direct restricted case URL               | Route guard implemented; browser execution unavailable |
| Case list record filtering               | Implemented                                            |
| Task list parent/assignment filtering    | Implemented                                            |
| Approval list and decision permissions   | Implemented                                            |
| Document and binary authorization checks | Implemented before UI download/view                    |
| Dashboard KPI scoping                    | Implemented                                            |
| Navigation permission filtering          | Implemented                                            |
| Global search record filtering           | Implemented                                            |
| User switching redirects to dashboard    | Implemented                                            |
| Access Denied screen                     | Implemented                                            |
| Organization/user cross-tenant filtering | Implemented                                            |
| Browser role journey automation          | Not executed                                           |

## Security limitation

This is a frontend prototype authorization simulation. Browser-side rules can be inspected or modified. The final production implementation must enforce the same policies in trusted backend services and database access layers.
