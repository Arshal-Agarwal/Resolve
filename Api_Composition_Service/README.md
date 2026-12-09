# API Composition Service

The API Composition Service is a thin, stateless edge component. It does not own domain records or access domain databases.

## Endpoints

- `GET /api/v1/search?q=...&page=0&size=10[&type=case]` combines authorized Case, Workflow/Task, User & Team, and RBAC results. A failed downstream source returns `503` with sanitized source states; the service never returns a success-shaped partial page. The global browsing window is 100 results.
- `GET /api/v1/dashboard/summary` (alias: `GET /api/v1/dashboard`) requires `DASHBOARD_READ` and aggregates caller-authorized live metrics.
- `GET /api/v1/health/services` requires `DASHBOARD_READ` and returns only configured service names and readiness states.
- `GET /health/live` and `GET /health/ready` provide liveness and Redis-dependent readiness.

The gateway forwards the caller's bearer token to each public owner API. It uses RBAC's internal permission-check API only to authorize dashboard and service-health aggregation. It never trusts browser-supplied tenant identifiers.

## Configuration

Compose supplies the JWKS/issuer, Redis and internal-token settings, allowed web origins, service base URLs, and bounded request timeouts. For local web development, copy `resolve-web/.env.example` and set `VITE_API_COMPOSITION_URL` to the gateway origin.

## Development

```powershell
npm install
npm test
npm start
```
