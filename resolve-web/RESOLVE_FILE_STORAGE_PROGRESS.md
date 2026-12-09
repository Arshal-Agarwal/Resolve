# Resolve Document Service Integration Progress

## Implemented

- Replaced the frontend IndexedDB file store with authenticated Document Service
  upload, association unlink, archive, preview, and download calls.
- Preserved supported association contexts for documents, cases, case tasks,
  workflow tasks, workflows, and approvals.
- Added stable upload idempotency keys for retrying the same selected file and
  association.
- Refreshes provider data after service mutations rather than fabricating local
  document or audit records.
- Displays preview/download failures instead of presenting local or seeded file
  content as a successful result.
- Removed the obsolete `fileStorageService` implementation.

## Verification

- `npm run build`: passed after the Document Service migration and the current
  organization/user/team/RBAC integration changes.
- `npx tsc --noEmit`: current changes are type-checked; remaining diagnostics are
  in the pre-existing password routes and composition dashboard/search clients.
- Full ESLint currently reports repository-wide CRLF/Prettier findings; targeted
  lint should be used to distinguish changed-file issues.
- Live upload, signed-URL CORS, scan-gating, and refresh-persistence behavior
  require a running backend and object store and have not been verified here.

## Remaining acceptance checks

1. Upload each supported association type and verify it appears after reload.
2. Unlink one association and confirm shared binaries and other associations
   remain available.
3. Verify archived, pending-scan, and infected documents cannot be downloaded.
4. Verify preview and download responses through the deployed signed-URL CORS
   configuration.
5. Confirm document versions, checksums, and duplicate-upload retries against
   the running service.
