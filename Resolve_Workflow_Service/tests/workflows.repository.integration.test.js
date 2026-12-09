const test = require("node:test");
const assert = require("node:assert/strict");

const databaseUrl = process.env.WORKFLOW_TEST_DATABASE_URL;
if (databaseUrl) {
    process.env.DATABASE_URL = databaseUrl;
    process.env.JWT_JWKS_URL = process.env.JWT_JWKS_URL || "http://localhost:4001/.well-known/jwks.json";
    process.env.JWT_ISSUER = process.env.JWT_ISSUER || "resolve-authentication-service";
    process.env.REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
    process.env.RBAC_SERVICE_URL = process.env.RBAC_SERVICE_URL || "http://localhost:4300";
}

test("workflow definitions, ordering, nested nodes and immutable versions persist", {
    skip: !databaseUrl && "Set WORKFLOW_TEST_DATABASE_URL to a disposable PostgreSQL database"
}, async (t) => {
    const { pool } = require("../src/db/pool");
    const { runMigrations } = require("../src/db/migrate");
    const repository = require("../src/workflows/workflows.repository");
    const { randomUUID } = require("node:crypto");
    t.after(() => pool.end());

    await runMigrations(pool);
    const tenantId = randomUUID();
    const actorId = randomUUID();
    const workflow = await repository.createWorkflow({
        tenantId,
        actorId,
        name: "Initial",
        description: ""
    });
    const edited = await repository.updateWorkflow({
        tenantId,
        workflowId: workflow.id,
        actorId,
        changes: { name: "Edited" }
    });
    assert.equal(edited.name, "Edited");
    assert.equal(edited.status, "draft");

    const first = await repository.addStage({
        tenantId, workflowId: workflow.id, actorId,
        stage: { name: "First", description: "" }
    });
    const firstStage = first.stages[0];
    const parent = await repository.addNode({
        tenantId, workflowId: workflow.id, actorId
    }, firstStage.id, {
        kind: "task", title: "Review", parentId: null, config: { required: true }
    });
    const parentId = parent.stages[0].nodes[0].id;
    const child = await repository.addNode({
        tenantId, workflowId: workflow.id, actorId
    }, firstStage.id, {
        kind: "approval",
        title: "Approve",
        parentId,
        config: { approver: { type: "role", id: "workflow-manager" } }
    });
    const childId = child.stages[0].nodes.find((node) => node.title === "Approve").id;
    assert.equal(child.stages[0].nodes.find((node) => node.id === childId).parentId, parentId);

    const secondStageResult = await repository.addStage({
        tenantId, workflowId: workflow.id, actorId,
        stage: { name: "Second", description: "" }
    });
    const secondStage = secondStageResult.stages[1];
    await assert.rejects(repository.addNode({
        tenantId, workflowId: workflow.id, actorId
    }, secondStage.id, {
        kind: "task", title: "Invalid parent", parentId, config: {}
    }), { code: "WORKFLOW_INVALID_PARENT" });
    await assert.rejects(repository.updateNode({
        tenantId, workflowId: workflow.id, actorId
    }, firstStage.id, parentId, { parentId: childId }), { code: "WORKFLOW_NODE_CYCLE" });

    const reorderedStages = await repository.reorderStages({
        tenantId, workflowId: workflow.id, actorId
    }, [secondStage.id, firstStage.id]);
    assert.deepEqual(reorderedStages.stages.map((stage) => stage.name), ["Second", "First"]);

    await repository.activateWorkflow({ tenantId, workflowId: workflow.id, actorId });
    const beforeEdit = await repository.getVersion(tenantId, workflow.id, 1);
    await repository.updateNode({
        tenantId, workflowId: workflow.id, actorId
    }, firstStage.id, parentId, { title: "Changed after activation" });
    const afterEdit = await repository.getVersion(tenantId, workflow.id, 2);
    assert.equal(beforeEdit.stages[1].nodes[0].title, "Review");
    assert.equal(afterEdit.stages[1].nodes[0].title, "Changed after activation");
    await assert.rejects(
        pool.query("UPDATE workflow_versions SET definition = '{}'::jsonb WHERE workflow_id = $1 AND version = 1", [workflow.id]),
        /workflow versions are immutable/
    );

    const reorderedNodes = await repository.reorderNodes({
        tenantId, workflowId: workflow.id, actorId
    }, firstStage.id, [childId, parentId]);
    assert.deepEqual(reorderedNodes.stages.find((stage) => stage.id === firstStage.id)
        .nodes.map((node) => node.id), [childId, parentId]);
    const withoutNodes = await repository.deleteNode({
        tenantId, workflowId: workflow.id, actorId
    }, firstStage.id, parentId);
    assert.equal(withoutNodes.stages.find((stage) => stage.id === firstStage.id).nodes.length, 0);
    const withoutStage = await repository.deleteStage({
        tenantId, workflowId: workflow.id, actorId
    }, secondStage.id);
    assert.equal(withoutStage.stages.some((stage) => stage.id === secondStage.id), false);

    const archived = await repository.archiveWorkflow({ tenantId, workflowId: workflow.id, actorId });
    assert.equal(archived.status, "archived");
    assert.equal((await repository.getVersion(tenantId, workflow.id, 1)).stages[1].name, "First");
    await assert.rejects(repository.updateWorkflow({
        tenantId, workflowId: workflow.id, actorId, changes: { name: "No longer editable" }
    }), { code: "WORKFLOW_ARCHIVED" });

    const draftToArchive = await repository.createWorkflow({
        tenantId, actorId, name: "Unused draft", description: ""
    });
    assert.equal((await repository.archiveWorkflow({
        tenantId, workflowId: draftToArchive.id, actorId
    })).status, "archived");
});
