# Resolve SQLite CRUD Demonstration

## Overview

The `/demo/crud` page is an isolated demonstration of persistent database-backed
CRUD inside the Resolve frontend. It uses a small local Python HTTP API and a
real SQLite file; it does not read from the Resolve prototype store, local
storage, or any Resolve microservice.

## Architecture and technology

- **Frontend:** existing React 19 and TanStack Start/Router application in
  `resolve-web`.
- **API:** Python 3 standard library (`http.server`, `sqlite3`); no extra Python
  packages are required.
- **Database:** SQLite, persisted at `data/resolve_demo.db` from the repository
  root. `RESOLVE_DEMO_DB` can override this path for isolated testing.
- The API listens on `127.0.0.1:8001` by default. The frontend calls that local
  API directly; the API does not connect to any Resolve services.

## Database creation, schema, and seed behavior

Starting the API creates the `data` directory and database file if needed,
creates `demo_records`, and adds ten sample records on first initialization
when the records table is empty. A `demo_metadata` marker records that the
one-time seed has been considered, so deleting all rows and restarting will
not repopulate them. Existing records are never reset on startup.

`demo_records` schema:

| Column | SQLite type | Constraint/default |
| --- | --- | --- |
| `id` | INTEGER | `PRIMARY KEY AUTOINCREMENT` |
| `name` | TEXT | `NOT NULL` |
| `email` | TEXT | `NOT NULL`, case-insensitive `UNIQUE` |
| `department` | TEXT | `NOT NULL` |
| `designation` | TEXT | `NOT NULL` |
| `status` | TEXT | `NOT NULL DEFAULT 'Active'`, limited to `Active` or `Inactive` |
| `created_at` | DATETIME | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `updated_at` | DATETIME | `NULL` until an update |

Database values are passed through parameterized SQLite queries. The generated
database is ignored by Git; `data/.gitkeep` keeps its parent directory present.

## Run the module

Use two terminals from the repository root:

1. Start the API:

   ```powershell
   python demo_api\server.py
   ```

   Or from `resolve-web`, run `npm run demo:api`.

2. Start the frontend:

   ```powershell
   Set-Location resolve-web
   npm run dev
   ```

3. Open the Vite URL printed in the terminal and visit `/demo/crud`. The page is
   also available from the sidebar under **Demonstration → SQLite CRUD Demo**.

The frontend defaults to `http://127.0.0.1:8001`. Set
`VITE_DEMO_API_URL` to a different API origin before starting/building the
frontend if needed. The API port and bind host can be changed with
`RESOLVE_DEMO_PORT` and `RESOLVE_DEMO_HOST`.

## CRUD API

All endpoints are under `/api/demo-records` and return JSON. Errors have the
shape `{"error":{"code":"...","message":"..."}}`.

| Method and path | Behavior |
| --- | --- |
| `GET /api/demo-records` | Read records and whole-database summary. Optional `search` searches name/email; `department` and `status` filter the returned records. |
| `GET /api/demo-records/:id` | Read one record; returns 404 if missing. |
| `POST /api/demo-records` | Create a record; returns 201. |
| `PUT /api/demo-records/:id` | Update a record; returns 404 if missing. |
| `DELETE /api/demo-records/:id` | Delete a record; returns 404 if missing. |

Create/update JSON fields: `name`, `email`, `department`, `designation`, and
optional `status`. Required fields and email format are validated; duplicate
emails return HTTP 409, invalid input returns HTTP 400, missing records return
HTTP 404, and database failures return HTTP 500. The collection GET response
includes `records` plus `summary.total`, `summary.active`, and per-department
counts.

## Inspect the database

The database file is:

```text
data\resolve_demo.db
```

In DB Browser for SQLite:

1. Choose **Open Database**.
2. Select `data\resolve_demo.db` in the repository.
3. Open **Database Structure** to inspect `demo_records`.
4. Open **Browse Data** and select `demo_records`.
5. After a frontend write, click **Write Changes** only if you edit data in DB
   Browser; the app's API writes are committed immediately.

The file is also readable with Python's SQLite module:

```powershell
python -c "import sqlite3; c=sqlite3.connect('data/resolve_demo.db'); print(c.execute('SELECT * FROM demo_records').fetchall()); c.close()"
```

## Examiner demonstration

1. Start the API and frontend, then open `/demo/crud`.
2. Show the existing database-backed rows and total/active counts.
3. Click **Add Record**, enter valid details, and save.
4. Verify the record appears in the table.
5. Use **Edit**, change a value, and save.
6. Verify the changed value in the table.
7. Click **Delete**, confirm, and verify the row disappears.
8. Open `data\resolve_demo.db` in DB Browser for SQLite.
9. Browse `demo_records` to show the inserted/updated/deleted database values.

## Verification results

- Python API tests: **3 passed**, including HTTP CRUD, case-insensitive duplicate
  email rejection, filtering, validation, missing records, persistence after
  reinitialization, and no reseed after the table is emptied.
- Frontend production build: **passed**.
- Frontend TypeScript check (`npx tsc --noEmit`): **passed**.
- ESLint on the changed frontend files: **passed**. Repository-wide lint also
  reports existing CRLF/Prettier errors in unrelated files.
- Browser verification against the local API: confirmed seeded records load,
  create/edit, duplicate feedback, search and department/status filters, delete
  confirmation, success feedback, and refreshed table values.
- Direct SQLite inspection confirmed the expected schema and ten initial seed
  rows in `data\resolve_demo.db`.

Run the API test suite from `resolve-web` with:

```powershell
npm run demo:api:test
```

## Known limitations

- This is a local examiner demo, not a production service: it has no
  authentication, authorization, pagination, or remote deployment setup.
- The default API bind is loopback-only and CORS is restricted to HTTP
  `localhost`/`127.0.0.1` origins.
- Status values are intentionally limited to `Active` and `Inactive`.
