# Resolve Local File Storage

## Architecture overview

Resolve keeps prototype metadata in `localStorage` and stores actual file binaries in IndexedDB. Attachment relationships connect entities to a single stored file record.

## Why IndexedDB

IndexedDB persists binary `Blob`/`File` data in the browser, avoids storing large base64 strings in `localStorage`, supports refresh and browser-profile persistence, and provides quota/error handling.

## Storage structure

- Database: `resolve_prototype_storage`
- Object store: `files`
- Key path: `id`

Each file record contains `id`, `originalName`, `mimeType`, `size`, `uploadedAt`, `lastModified`, `storageType`, and `blob`.

## Attachment relationships

Relationships are persisted in the Resolve prototype store under `attachmentRelationships`. Each relationship contains `id`, `fileId`, `entityType`, `entityId`, `uploadedAt`, `uploadedBy`, and optional `description`.

Supported entity types are `document`, `case`, `case_task`, `workflow_task`, `workflow`, and `approval`. A file is stored once and can be referenced by multiple entities.

## Upload flow

The shared `FileUpload` component validates empty files, duplicate selections, and the 25 MB default size limit. Valid files are saved through `fileStorageService.saveFile()` and relationships or document records are then added to Resolve state.

## Viewing

PDF files use an embedded browser viewer. Images use an image preview. Text files are displayed as readable text. Unsupported formats show `Preview unavailable — download to open this file.` SVG and arbitrary HTML are not rendered as application content.

## Download

Downloads retrieve the actual `Blob` from IndexedDB and use the original filename.

## Removal and cleanup

Removing an attachment removes only its relationship. A binary is deleted from IndexedDB only by the safe orphan cleanup path when no attachment or document relationship remains. Deleting a document or entity removes its relationships; shared binaries remain while another relationship references them.

## Supported modules

- Document Management
- Case creation, editing, and detail
- Case task creation and editing
- Workflow task creation and editing
- Workflow-level supporting documents
- Approval supporting documents
- Workflow documents visible on the related case page

## Testing

1. Upload a PDF in Documents and verify the document row.
2. Refresh and open or download the file.
3. Create a case with supporting files.
4. Add and remove case attachments.
5. Create or edit a case task and workflow task with supporting files.
6. Refresh and verify relationships remain visible.
7. Remove one entity association and confirm other references remain intact.

## Known limitations

Storage is scoped to the current browser profile and origin. Clearing browser storage removes IndexedDB and prototype metadata. Browser-local storage is not a backup or shared backend.

## Future backend integration

Replace IndexedDB writes with signed upload/download API operations, persist relationships in the backend, use server-side malware/type validation, and continue to keep binary bodies out of metadata and `localStorage`.
