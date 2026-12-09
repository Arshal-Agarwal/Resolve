# Resolve Notification Service

Notification Service owns the persistent, tenant-scoped user inbox. It
consumes selected business events from Kafka and stores notification records
in PostgreSQL; inbox data is not shared through browser local storage.

## Run locally

Configure the root `.env` using `.env.example`, then start the service and its
dependencies:

```powershell
docker compose up --build notification-service
```

The API is available at `http://localhost:3007`. Root Compose maps its
PostgreSQL database to host port `5438`. The service applies its versioned
database migrations at startup.

For native development, provide the environment variables listed below and
run:

```powershell
npm ci
npm test
npm start
```

## API

All inbox endpoints require a verified Resolve access token. Tenant and user
scope come from that token; callers cannot select another tenant or user.

| Method | Path | Behavior |
|---|---|---|
| `GET` | `/api/v1/notifications?page=0&size=20&unreadOnly=false` | Paginated inbox and unread count |
| `PATCH` | `/api/v1/notifications/{id}/read` | Mark one notification read; only within the caller's inbox |
| `PUT` | `/api/v1/notifications/read-all` | Mark all of the caller's unread notifications read |

`GET /health/live` is a liveness probe. `GET /health/ready` checks PostgreSQL,
Redis, and Kafka connectivity.

## Event delivery

The consumer subscribes to case assignment, case status changes (only rejected
status generates a notification), case resolution, task creation, and approval
requested/completed events. Team and role targets expand through tenant-scoped
internal User & Team and RBAC APIs. The actor is excluded from recipients.

The consumer persists event receipts and notifications transactionally and
tracks topic/partition/offset processing. It commits Kafka offsets only after a
durable result or a successful DLQ handoff. Duplicate deliveries are
idempotent; database or recipient-resolution failures retry without committing
the offset. Exhausted/invalid messages are retained in the topic's `.dlq`.

## Configuration

The root Compose configuration supplies these settings:

- `DATABASE_URL`, `REDIS_URL`, `JWT_JWKS_URL`, and `JWT_ISSUER`
- `RBAC_SERVICE_URL`, `USER_TEAM_SERVICE_URL`, `INTERNAL_SERVICE_TOKEN`,
  `INTERNAL_JWT_SECRET`, and `INTERNAL_JWT_ISSUER`
- `KAFKA_BOOTSTRAP_SERVERS`, `KAFKA_CLIENT_ID`, and
  `KAFKA_CONSUMER_GROUP_ID`
- Optional `KAFKA_MAX_DELIVERY_ATTEMPTS` (default `5`),
  `KAFKA_RETRY_BASE_MS` (default `1000`), `INTERNAL_TIMEOUT_MS` (default
  `3000`), and `WEB_ORIGINS`

Set `VITE_NOTIFICATION_API_URL` in the web build environment when the API is
not at `http://localhost:3007`.
