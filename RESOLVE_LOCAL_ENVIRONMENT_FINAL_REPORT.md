# RESOLVE Local Environment Final Report

**Verdict: SUCCESS — COMPLETE LOCAL STACK RUNNING**

**Checked:** 10 December 2026 (Asia/Calcutta)  
**Workspace:** `D:\Frontend\Resolve`  
**Frontend:** [http://localhost:5173](http://localhost:5173)

## Outcome

The native Windows development stack starts, reports ready, stops cleanly, and restarts. At final verification the orchestrator was ready, all configured infrastructure and ten API services were healthy, and the frontend returned HTTP 200 on port 5173. The managed command session was left running for development.

`npm run dev:check` passed after correcting the Kafka readiness probe. `npm run dev:status` showed the orchestrator and each managed service ready. Redis returned `PONG`; MySQL on 3307 completed its greeting handshake; PostgreSQL on 5433 accepted connections; Kafka on 9092 answered the broker ApiVersions protocol request; SeaweedFS master/filer and the Document service's authenticated S3 bucket readiness check succeeded; ClamAV answered and scanned; Mailpit HTTP on 8025 and SMTP on 1025 listened; all ten APIs and the Vite frontend were ready.

The frontend returned HTTP 200. A browser CORS preflight from `http://localhost:5173` to Auth returned 204 with the expected origin and credentials headers. No browser automation runtime was available, so this confirms HTTP and CORS readiness rather than a visual browser walkthrough.

## Diagnosis and repairs

The configured Redis distribution is a native Windows `redis-server.exe`. Its 6379 listener was traced to the managed process tree (with `cmd.exe` as launcher), and a separate isolated-port probe returned `PONG`. The initial user-reported failure could not be reproduced exactly once local-machine access was available; the initial restricted command context did deny access to the Redis CLI. Therefore the report confirms the repaired and verified startup outcome without claiming an unproven original root cause.

The former Kafka readiness check invoked a `.bat` command-line client. Under concurrent health probes it emitted Windows input-redirection errors and launched JVM processes that failed native memory allocation. The health check now sends Kafka's ApiVersions request directly over TCP, avoiding extra Java processes. Java version parsing was also made robust to multiple output lines. The generated crash dump files from those diagnostics were removed.

During final validation, the frontend's Node process later exited with code 134; its log records `FATAL ERROR: Zone Allocation failed - process out of memory`. The native dependencies remained intact. A complete managed restart brought every service and the frontend back to ready, and a subsequent managed status check plus HTTP request both passed. The stack is left running, but this observed Vite memory exhaustion is a stability issue to monitor; the restart does not establish long-duration stability.

Service manifests and status output now identify the actual listener process and its parent launcher. The process manager uses a cached Windows process snapshot to map managed listener ancestry. The process safety tests passed, including descendant cleanup and preservation of an unrelated process. Mailpit readiness now checks both its HTTP API and SMTP port.

While restoring the stack for account setup, a stopped ClamAV daemon caused PowerShell's strict native-stderr handling to abort the prerequisite probe before startup could launch ClamAV. The probe now treats that expected not-ready response as a failed health result; the orchestrator then starts ClamAV normally. The subsequent restart brought ClamAV and all other components to ready.

The local ignored Auth `.env` had a duplicate loopback origin. `WEB_ORIGINS` was corrected to `http://localhost:5173,http://127.0.0.1:5173`; this resolved the local Auth browser-origin integration assertion. Credentials were not included in this report.

## Restart, persistence, and safety evidence

- `npm run dev:stop`, `npm run dev`, and a subsequent `npm run dev:restart` completed. A duplicate `npm run dev` correctly reported that the stack was already managed instead of creating another copy.
- A unique temporary Redis marker with a TTL survived a stack restart. It then expired naturally; no unrelated Redis key was deleted.
- No database was reset, no Kafka storage was formatted, and no Redis persistence files or SeaweedFS storage were recreated.
- A benign file scan passed. A TCP `INSTREAM` EICAR test was detected as `Eicar-Test-Signature FOUND`. This verifies the local scanner, not the application's complete document upload and authorization flow.
- The configured SeaweedFS S3 root URL returns HTTP 403 without authorization; Document readiness performs an authenticated `HeadBucket` and reported ready.

## Verification summary

Backend unit suites reported 439 passed and 11 skipped, with one skipped suite. Frontend Vitest reported 15 passed; TypeScript checking and production build passed. Frontend lint passed with zero errors and 13 existing Fast Refresh warnings. Process safety tests passed (3). PowerShell scripts parsed, service configuration JSON parsed, and `git diff --check` passed.

These checks establish a usable local development environment at final verification. They do not establish long-duration frontend stability or full product acceptance: database-backed integration tests were skipped because the configured database roles cannot create disposable databases, and a real browser workflow was not run. See [the final acceptance and gap report](RESOLVE_FINAL_ACCEPTANCE_AND_GAP_REPORT.md) for the acceptance status and remaining work.

## Run commands

From the repository root:

```powershell
npm run dev          # start (or report already managed)
npm run dev:status   # inspect readiness
npm run dev:check    # run prerequisite and component checks
npm run dev:restart  # stop and start the managed stack
npm run dev:stop     # stop the managed stack
```

The stack was left running at `http://localhost:5173` at report completion.
