process.env.DATABASE_URL = "postgresql://case:case@localhost:5432/case";
process.env.JWT_JWKS_URL = "http://localhost:4001/.well-known/jwks.json";
process.env.JWT_ISSUER = "resolve-authentication-service";
process.env.REDIS_URL = "redis://localhost:6379";
process.env.INTERNAL_SERVICE_TOKEN = "test-internal-service-token-at-least-32";
process.env.INTERNAL_JWT_SECRET = "test-internal-jwt-secret-at-least-32-characters";
process.env.RBAC_SERVICE_URL = "http://localhost:4300";
process.env.USER_TEAM_SERVICE_URL = "http://localhost:8080";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createCasesService } = require("../src/cases/cases.service");

test("list authorization is applied before visible page and totals are returned", async () => {
    const candidates = Array.from({ length: 250 }, (_, index) => ({ id: index + 1 }));
    const offsets = [];
    const decisions = [];
    const service = createCasesService({
        casesRepository: {
            async countCandidates() {
                return candidates.length;
            },
            async listCandidateBatch({ limit, offset }) {
                offsets.push(offset);
                return candidates.slice(offset, offset + limit);
            }
        },
        async authorizeCandidates(req, batch, permission) {
            assert.equal(permission, "CASE_READ");
            const batchDecisions = batch.map((item) => item.id % 5 !== 0);
            decisions.push(...batchDecisions);
            return batchDecisions;
        }
    });

    const result = await service.listCases({
        req: {},
        tenantId: "tenant-a",
        filters: {},
        page: 1,
        size: 25
    });

    assert.deepEqual(offsets, [0, 100, 200]);
    assert.equal(decisions.length, 250);
    assert.equal(result.totalElements, 200);
    assert.equal(result.totalPages, 8);
    assert.deepEqual(result.content.map((item) => item.id), [
        32, 33, 34, 36, 37, 38, 39, 41, 42, 43, 44, 46, 47, 48, 49,
        51, 52, 53, 54, 56, 57, 58, 59, 61, 62
    ]);
});

test("list fails closed when bulk authorization decisions are malformed", async () => {
    const service = createCasesService({
        casesRepository: {
            async countCandidates() { return 1; },
            async listCandidateBatch() { return [{ id: "case-a" }]; }
        },
        async authorizeCandidates() { return []; }
    });

    await assert.rejects(service.listCases({
        req: {},
        tenantId: "tenant-a",
        filters: {},
        page: 0,
        size: 20
    }), /must align with candidate records/);
});

test("dashboard summary counts only cases authorized for the caller", async () => {
    const cases = [
        {
            id: "case-a", case_ref: "CASE-A", title: "Open case", summary: "",
            tenant_id: "tenant-a", created_by: "user-a", owner_user_id: "user-a",
            assigned_user_ids: [], assigned_team_ids: [], assigned_role_ids: [],
            related_user_ids: [], related_role_ids: [], workflow_id: null,
            lifecycle_state: "OPEN", blocked_at: null, block_reason: null,
            priority: "HIGH", version: 1, archived_at: null,
            created_at: new Date("2025-01-01T00:00:00Z"),
            updated_at: new Date("2025-01-02T00:00:00Z")
        },
        {
            id: "case-b", case_ref: "CASE-B", title: "Resolved case", summary: "",
            tenant_id: "tenant-a", created_by: "user-b", owner_user_id: null,
            assigned_user_ids: [], assigned_team_ids: [], assigned_role_ids: [],
            related_user_ids: [], related_role_ids: [], workflow_id: null,
            lifecycle_state: "RESOLVED", blocked_at: null, block_reason: null,
            priority: "LOW", version: 1, archived_at: null,
            created_at: new Date("2025-01-01T00:00:00Z"),
            updated_at: new Date("2025-01-03T00:00:00Z")
        },
        {
            id: "case-hidden", case_ref: "CASE-HIDDEN", title: "Hidden case", summary: "",
            tenant_id: "tenant-a", created_by: "user-c", owner_user_id: null,
            assigned_user_ids: [], assigned_team_ids: [], assigned_role_ids: [],
            related_user_ids: [], related_role_ids: [], workflow_id: null,
            lifecycle_state: "REVIEW", blocked_at: null, block_reason: null,
            priority: "MEDIUM", version: 1, archived_at: null,
            created_at: new Date("2025-01-01T00:00:00Z"),
            updated_at: new Date("2025-01-04T00:00:00Z")
        }
    ];
    const service = createCasesService({
        casesRepository: {
            async countCandidates({ filters }) {
                assert.deepEqual(filters, {});
                return cases.length;
            },
            async listCandidateBatch({ offset, limit }) {
                return cases.slice(offset, offset + limit);
            }
        },
        async authorizeCandidates(_req, batch) {
            return batch.map((item) => item.id !== "case-hidden");
        }
    });

    const summary = await service.getDashboardSummary({ req: {}, tenantId: "tenant-a" });
    assert.equal(summary.total, 2);
    assert.deepEqual(summary.byStatus, { open: 1, in_review: 0, blocked: 0, resolved: 1 });
    assert.deepEqual(summary.byPriority, { low: 1, medium: 0, high: 1 });
    assert.deepEqual(summary.recentCases.map((item) => item.id), ["case-a", "case-b"]);
});
