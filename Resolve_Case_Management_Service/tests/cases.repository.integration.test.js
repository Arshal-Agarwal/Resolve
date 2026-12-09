const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");

const testDatabaseUrl = process.env.CASE_TEST_DATABASE_URL;
process.env.DATABASE_URL = testDatabaseUrl || "postgresql://case:case@localhost:5432/case";

test("PostgreSQL case CRUD, idempotency, tenant filters, concurrency and archive history", {
    skip: !testDatabaseUrl
}, async () => {
    const { Pool } = require("pg");
    const adminPool = new Pool({ connectionString: testDatabaseUrl });
    const schema = `case_test_${process.pid}_${randomUUID().replace(/-/g, "")}`;
    let pool;

    try {
        await adminPool.query(`CREATE SCHEMA "${schema}"`);
        const scopedUrl = new URL(testDatabaseUrl);
        scopedUrl.searchParams.set("options", `-c search_path=${schema}`);
        process.env.DATABASE_URL = scopedUrl.toString();

        pool = require("../src/db/pool").pool;
        const { runMigrations } = require("../src/db/migrate");
        const repository = require("../src/cases/cases.repository");
        const { HttpError } = require("../src/errors/HttpError");
        await runMigrations(pool);

        const tenantId = "22222222-2222-4222-8222-222222222222";
        const otherTenantId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
        const actorId = "11111111-1111-4111-8111-111111111111";
        const assignedUserId = "33333333-3333-4333-8333-333333333333";
        const reassignedUserId = "44444444-4444-4444-8444-444444444444";
        const workflowId = "55555555-5555-4555-8555-555555555555";
        const teamId = "66666666-6666-4666-8666-666666666666";

        async function create(tenant, title, key, assignments = {}) {
            const caseData = {
                title,
                summary: "",
                priority: "MEDIUM",
                assignedUserIds: [],
                assignedTeamIds: [],
                assignedRoleIds: [],
                relatedUserIds: [],
                relatedRoleIds: [],
                ...assignments
            };
            const requestFingerprint = createHash("sha256")
                .update(JSON.stringify(caseData))
                .digest("hex");
            return repository.createCase({
                tenantId: tenant,
                actorId,
                caseData,
                idempotencyKey: key,
                requestFingerprint,
                requestId: "integration-request",
                traceId: "integration-trace"
            });
        }

        const gamma = await create(tenantId, "Gamma", "create-gamma", {
            priority: "HIGH",
            workflowId,
            assignedUserIds: [assignedUserId]
        });
        const replay = await create(tenantId, "Gamma", "create-gamma", {
            priority: "HIGH",
            workflowId,
            assignedUserIds: [assignedUserId]
        });
        const alpha = await create(tenantId, "Alpha", "create-alpha");
        const otherTenantCase = await create(otherTenantId, "Other tenant", "create-other");

        assert.match(gamma.case.ref, /^CASE-\d{4}-\d{8,}$/);
        assert.notEqual(gamma.case.ref, alpha.case.ref);
        assert.equal(replay.replayed, true);
        assert.equal(replay.case.id, gamma.case.id);
        await assert.rejects(repository.updateCase({
            tenantId,
            caseId: gamma.case.id,
            actorId,
            expectedVersion: 1,
            changes: { workflowId: "77777777-7777-4777-8777-777777777777" },
            requestId: "integration-request",
            traceId: "integration-trace"
        }), { status: 409, code: "CASE_WORKFLOW_IMMUTABLE" });
        await assert.rejects(create(tenantId, "Different payload", "create-gamma"), {
            status: 409,
            code: "IDEMPOTENCY_KEY_REUSED"
        });

        assert.equal((await repository.findCase(tenantId, gamma.case.id)).title, "Gamma");
        assert.equal(await repository.findCase(tenantId, otherTenantCase.case.id), null);
        assert.equal(await repository.countCandidates({ tenantId, filters: {} }), 2);
        assert.equal(await repository.countCandidates({
            tenantId,
            filters: { assignedUserId }
        }), 1);
        assert.equal(await repository.countCandidates({
            tenantId,
            filters: { q: gamma.case.ref }
        }), 1);

        const sorted = await repository.listCandidateBatch({
            tenantId,
            filters: {},
            sort: "title",
            sortDirection: "asc",
            limit: 10,
            offset: 0
        });
        assert.deepEqual(sorted.map((item) => item.title), ["Alpha", "Gamma"]);

        const updates = await Promise.allSettled([
            repository.updateCase({
                tenantId,
                caseId: gamma.case.id,
                actorId,
                expectedVersion: 1,
                changes: { summary: "concurrent update A" },
                requestId: "integration-request",
                traceId: "integration-trace"
            }),
            repository.updateCase({
                tenantId,
                caseId: gamma.case.id,
                actorId,
                expectedVersion: 1,
                changes: { summary: "concurrent update B" },
                requestId: "integration-request",
                traceId: "integration-trace"
            })
        ]);
        assert.equal(updates.filter((result) => result.status === "fulfilled").length, 1);
        const conflict = updates.find((result) => result.status === "rejected");
        assert.ok(conflict.reason instanceof HttpError);
        assert.equal(conflict.reason.status, 409);

        const current = await repository.findCase(tenantId, gamma.case.id);
        await assert.rejects(repository.transitionCase({
            tenantId,
            caseId: alpha.case.id,
            actorId,
            expectedVersion: 1,
            targetLifecycleState: "ASSIGNED",
            requestId: "integration-request",
            traceId: "integration-trace"
        }), { status: 409, code: "CASE_ASSIGNMENT_REQUIRED" });

        const reassigned = await repository.updateAssignments({
            tenantId,
            caseId: gamma.case.id,
            actorId,
            expectedVersion: current.version,
            changes: { assignedUserIds: [reassignedUserId], assignedTeamIds: [teamId] },
            requestId: "integration-request",
            traceId: "integration-trace"
        });
        assert.deepEqual(reassigned.assignedUserIds, [reassignedUserId]);
        assert.deepEqual(reassigned.assignedTeamIds, [teamId]);

        const assigned = await repository.transitionCase({
            tenantId,
            caseId: gamma.case.id,
            actorId,
            expectedVersion: reassigned.version,
            targetLifecycleState: "ASSIGNED",
            requestId: "integration-request",
            traceId: "integration-trace"
        });
        const investigating = await repository.transitionCase({
            tenantId,
            caseId: gamma.case.id,
            actorId,
            expectedVersion: assigned.version,
            targetLifecycleState: "INVESTIGATION",
            requestId: "integration-request",
            traceId: "integration-trace"
        });
        const reviewing = await repository.transitionCase({
            tenantId,
            caseId: gamma.case.id,
            actorId,
            expectedVersion: investigating.version,
            targetLifecycleState: "REVIEW",
            requestId: "integration-request",
            traceId: "integration-trace"
        });
        assert.equal(reviewing.status, "in_review");
        await assert.rejects(repository.transitionCase({
            tenantId,
            caseId: gamma.case.id,
            actorId,
            expectedVersion: reviewing.version,
            targetLifecycleState: "RESOLVED",
            requestId: "integration-request",
            traceId: "integration-trace"
        }), { status: 409, code: "CASE_INVALID_TRANSITION" });

        const blocked = await repository.setCaseBlocked({
            tenantId,
            caseId: gamma.case.id,
            actorId,
            expectedVersion: reviewing.version,
            blocked: true,
            reason: "Awaiting independent review",
            requestId: "integration-request",
            traceId: "integration-trace"
        });
        assert.equal(blocked.status, "blocked");
        const unblocked = await repository.setCaseBlocked({
            tenantId,
            caseId: gamma.case.id,
            actorId,
            expectedVersion: blocked.version,
            blocked: false,
            requestId: "integration-request",
            traceId: "integration-trace"
        });
        assert.equal(unblocked.status, "in_review");

        const parentComment = await repository.addComment({
            tenantId,
            caseId: gamma.case.id,
            actorId,
            body: "Review findings",
            parentId: null,
            requestId: "integration-request",
            traceId: "integration-trace"
        });
        const reply = await repository.addComment({
            tenantId,
            caseId: gamma.case.id,
            actorId,
            body: "Acknowledged",
            parentId: parentComment.id,
            requestId: "integration-request",
            traceId: "integration-trace"
        });
        assert.equal(reply.parentId, parentComment.id);
        await assert.rejects(repository.addComment({
            tenantId,
            caseId: alpha.case.id,
            actorId,
            body: "Cross-case reply",
            parentId: parentComment.id,
            requestId: "integration-request",
            traceId: "integration-trace"
        }), { status: 404, code: "CASE_COMMENT_PARENT_NOT_FOUND" });

        const statusHistory = await repository.listStatusHistory({
            tenantId, caseId: gamma.case.id, limit: 20, offset: 0
        });
        assert.equal(statusHistory.totalElements, 5);
        assert.ok(statusHistory.content.some((entry) => entry.toStatus === "in_review"));
        const assignmentHistory = await repository.listAssignmentHistory({
            tenantId, caseId: gamma.case.id, limit: 20, offset: 0
        });
        assert.equal(assignmentHistory.totalElements, 2);
        const comments = await repository.listComments({
            tenantId, caseId: gamma.case.id, limit: 20, offset: 0
        });
        assert.equal(comments.totalElements, 2);

        const latest = await repository.findCase(tenantId, gamma.case.id);
        const archived = await repository.archiveCase({
            tenantId,
            caseId: gamma.case.id,
            actorId,
            expectedVersion: latest.version,
            requestId: "integration-request",
            traceId: "integration-trace"
        });
        assert.ok(archived.archivedAt);
        assert.equal(await repository.findCase(tenantId, gamma.case.id), null);
        assert.ok((await repository.findCase(tenantId, gamma.case.id, { includeArchived: true })).archived_at);
        assert.equal(await repository.countCandidates({ tenantId, filters: {} }), 1);

        const history = await repository.listHistory({
            tenantId,
            caseId: gamma.case.id,
            limit: 10,
            offset: 0
        });
        assert.deepEqual(
            new Set(history.content.map((entry) => entry.eventType)),
            new Set([
                "CASE_CREATED", "CASE_UPDATED", "CASE_ASSIGNED",
                "CASE_STATUS_CHANGED", "CASE_BLOCKED", "CASE_UNBLOCKED",
                "COMMENT_ADDED", "CASE_ARCHIVED"
            ])
        );
    } finally {
        if (pool) {
            await pool.end();
        }
        await adminPool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await adminPool.end();
    }
});
