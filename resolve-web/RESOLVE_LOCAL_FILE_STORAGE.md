# Resolve Document Service Storage

Resolve's production document and attachment flows use the authenticated Document
Service API. File binaries are not stored in `localStorage` or IndexedDB.

## Architecture

- Uploads send the binary and association context to the Document Service.
- Document metadata and associations are read from the service-backed provider.
- Unlinking removes one association; archiving a document is a service operation.
- Preview and download request a service URL and load the returned file content.
- The service owns binary storage, versions, checksums, and scan state.

Supported association contexts are `document`, `case`, `case_task`,
`workflow_task`, `workflow`, and `approval`.

## UI behavior

The shared file components provide upload selection, metadata display, preview,
download, and unlink operations. Upload and archive actions are available from
the Documents, Cases, Tasks, Workflows, and Approvals screens where relevant.
Mutation failures are surfaced through the application's error notification
state; file previews also display request failures.

Archived or scan-blocked downloads are rejected by the Document Service. The
frontend does not fall back to a browser-local copy.

## Integration requirements

- Configure the authenticated Document Service URL using `VITE_DOCUMENT_API_URL`.
- The service's redirect to a signed object-storage URL must be permitted by the
  deployment's browser CORS policy.
- Browser-level upload, preview, download, scan-gating, and shared-association
  checks require a running backend and object store; a frontend build alone does
  not verify those flows.
