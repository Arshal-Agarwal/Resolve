# Resolve Record-Level Access Audit

## Original gaps

| Module         | Original behavior                                                                           | Required behavior                                                     | Change                                                             |
| -------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Cases          | Organization/role checks could expose broader cases                                         | Creator, direct assignee, role, relation or documented oversight only | Replaced broad fallback with explicit ownership checks             |
| Case tasks     | Task visibility could ignore task ownership                                                 | Parent-case access plus task creator/assignee/role access             | Added task-specific deny-by-default checks                         |
| Workflows      | Organization checks and role fallback were too broad                                        | Creator, assignee, role, relation or explicit case relationship       | Added record ownership fields and related-case exception           |
| Workflow tasks | Shared parent workflow alone could expose tasks                                             | Parent workflow access plus task relationship checks                  | Workflow task file relationships now require workflow access       |
| Approvals      | Broad org/auditor checks and display fallback                                               | Creator/requester, approver user/role or oversight exception          | Removed unrelated organization-wide approval fallback              |
| Documents      | Parent case access was generally inherited but file controls lacked centralized file checks | Entity/parent/task/approval access before view/download/delete        | Added `canAccessFile` relationship check                           |
| Dashboard      | Counts used global mock collections                                                         | Accessible record collections only                                    | Scoped all dashboard KPIs and activity                             |
| Search         | Search returned module records without some ownership checks                                | Central record-level filtering                                        | Added access filtering for cases/workflows/tasks and entity search |
| Audit          | Global organizationless events could leak                                                   | Accessible case events plus explicit audit oversight                  | Added case and role scoping                                        |

## Ownership model

Extended seed models with:

- `createdBy`
- `assignedUserId`
- `assignedRoleId` / `assignedRoleIds`
- `assignedTeamId`
- `relatedUserIds`
- `relatedRoleIds`
- `organizationId`

## Access precedence

1. Active user required.
2. Module permission required.
3. Organization boundary required.
4. Platform administrator exception.
5. Organization administrator scope exception.
6. Auditor scope exception.
7. Creator/direct assignee/team/role/relation match.
8. Missing ownership metadata denies access.

## Seed migration

The seed store version was advanced to `resolve.store.v7`. Seed cases, tasks, workflows and approvals now contain explicit creator, assignee and role metadata. Existing local state should be reset through the demo reset control if older browser state lacks complete ownership fields.

## Verification

- `npx tsc --noEmit`: passed.
- `npm run test:rbac`: 9 passed.
- `npm run demo:api:test`: 3 passed.
- Targeted ESLint: 0 errors; Fast Refresh warnings remain.
- `NODE_OPTIONS=--max-old-space-size=4096 npm run build`: passed client, SSR and Nitro.
- Browser role journeys: not executed.

## Limitation

Frontend state remains inspectable and modifiable. This implementation demonstrates intended record-level access but production security must enforce equivalent policies in trusted backend services and data-access layers.
