const test = require("node:test");
const assert = require("node:assert/strict");

const databaseUrl = process.env.WORKFLOW_TEST_DATABASE_URL;
if (databaseUrl) {
    process.env.DATABASE_URL = databaseUrl;
    process.env.JWT_JWKS_URL = process.env.JWT_JWKS_URL || "http://localhost:4001/.well-known/jwks.json";
    process.env.JWT_ISSUER = process.env.JWT_ISSUER || "resolve-authentication-service";
    process.env.REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
    process.env.RBAC_SERVICE_URL = process.env.RBAC_SERVICE_URL || "http://localhost:4300";
    process.env.USER_TEAM_SERVICE_URL = process.env.USER_TEAM_SERVICE_URL || "http://localhost:8080";
    process.env.CASE_MANAGEMENT_SERVICE_URL = process.env.CASE_MANAGEMENT_SERVICE_URL || "http://localhost:3002";
    process.env.INTERNAL_SERVICE_TOKEN = process.env.INTERNAL_SERVICE_TOKEN || "test-internal-service-token-32-chars";
    process.env.INTERNAL_JWT_SECRET = process.env.INTERNAL_JWT_SECRET || "test-internal-jwt-secret-32-characters";
}

test("workflow definitions and immutable runtime task instances persist independently", {
    skip: !databaseUrl && "Set WORKFLOW_TEST_DATABASE_URL to a disposable PostgreSQL database"
}, async (t) => {
    const { pool } = require("../src/db/pool");
    const { runMigrations } = require("../src/db/migrate");
    const repository = require("../src/workflows/workflows.repository");
    const runtimeRepository = require("../src/runtime/runtime.repository");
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

    const runtimeWorkflow = await repository.createWorkflow({
        tenantId, actorId, name: "Runtime workflow", description: ""
    });
    const runtimeStageResult = await repository.addStage({
        tenantId, workflowId: runtimeWorkflow.id, actorId,
        stage: { name: "Work", description: "" }
    });
    const runtimeStage = runtimeStageResult.stages[0];
    const assignedUserId = randomUUID();
    const taskTemplateResult = await repository.addNode({
        tenantId, workflowId: runtimeWorkflow.id, actorId
    }, runtimeStage.id, {
        kind: "task",
        title: "Template task",
        parentId: null,
        config: {
            required: true,
            priority: "high",
            assigneeRule: { type: "user", id: assignedUserId },
            dueDateRule: { durationDays: 2 }
        }
    });
    const templateNodeId = taskTemplateResult.stages[0].nodes[0].id;
    await repository.activateWorkflow({ tenantId, workflowId: runtimeWorkflow.id, actorId });

    const caseId = randomUUID();
    const instance = await runtimeRepository.createWorkflowInstance({
        tenantId,
        caseId,
        workflowId: runtimeWorkflow.id,
        workflowVersion: 1,
        actorId
    });
    assert.equal(instance.workflowVersion, 1);
    assert.equal(instance.stageGate.requiredTasksComplete, false);
    const runtimeTasks = await runtimeRepository.listTasks({
        tenantId, caseId, page: 0, size: 20
    });
    assert.equal(runtimeTasks.content.length, 1);
    const templateTask = runtimeTasks.content[0];
    assert.equal(templateTask.templateNodeId, templateNodeId);
    assert.equal(templateTask.title, "Template task");
    assert.equal(templateTask.assigneeUserId, assignedUserId);
    assert.ok(templateTask.dueDate instanceof Date);

    const requiredManualTask = await runtimeRepository.createTask({
        tenantId, caseId, actorId,
        input: {
            title: "Manual stage task",
            description: "",
            priority: "medium",
            assigneeUserId: null,
            assigneeTeamId: null,
            dueDate: null,
            requiredForStage: true,
            workflowInstanceId: instance.id,
            stageId: runtimeStage.id,
            dependsOnTaskIds: []
        }
    });
    const afterManualTask = await runtimeRepository.getWorkflowInstance(tenantId, instance.id);
    assert.equal(afterManualTask.stageGate.incompleteRequiredTaskIds.length, 2);
    await runtimeRepository.completeTask({ tenantId, taskId: templateTask.id });
    assert.equal((await runtimeRepository.getWorkflowInstance(tenantId, instance.id))
        .stageGate.requiredTasksComplete, false);
    await runtimeRepository.completeTask({ tenantId, taskId: requiredManualTask.id });
    assert.equal((await runtimeRepository.getWorkflowInstance(tenantId, instance.id))
        .stageGate.requiredTasksComplete, true);

    await repository.updateNode({
        tenantId, workflowId: runtimeWorkflow.id, actorId
    }, runtimeStage.id, templateNodeId, { title: "Changed template task" });
    const unchangedInstance = await runtimeRepository.getWorkflowInstance(tenantId, instance.id);
    const unchangedTask = await runtimeRepository.getTask(tenantId, templateTask.id);
    assert.equal(unchangedInstance.workflowVersion, 1);
    assert.equal(unchangedTask.title, "Template task");
    await assert.rejects(
        pool.query("UPDATE runtime_tasks SET template_snapshot = '{}'::jsonb WHERE id = $1", [templateTask.id]),
        /runtime task origin snapshots are immutable/
    );
    await assert.rejects(
        pool.query("UPDATE workflow_instances SET workflow_version = 2 WHERE id = $1", [instance.id]),
        /workflow instance definition and case links are immutable/
    );
    const nextCaseInstance = await runtimeRepository.createWorkflowInstance({
        tenantId,
        caseId: randomUUID(),
        workflowId: runtimeWorkflow.id,
        workflowVersion: 2,
        actorId
    });
    const nextCaseTasks = await runtimeRepository.listTasks({
        tenantId, caseId: nextCaseInstance.caseId, page: 0, size: 20
    });
    assert.equal(nextCaseTasks.content[0].title, "Changed template task");

    const independentTask = async (targetCaseId, extra = {}) => runtimeRepository.createTask({
        tenantId, caseId: targetCaseId, actorId,
        input: {
            title: "Independent task",
            description: "",
            priority: "medium",
            assigneeUserId: null,
            assigneeTeamId: null,
            dueDate: null,
            requiredForStage: false,
            dependsOnTaskIds: [],
            ...extra
        }
    });
    const prerequisite = await independentTask(caseId);
    const dependent = await independentTask(caseId, { dependsOnTaskIds: [prerequisite.id] });
    await assert.rejects(runtimeRepository.completeTask({
        tenantId, taskId: dependent.id
    }), { code: "TASK_DEPENDENCIES_INCOMPLETE" });
    const updatedTask = await runtimeRepository.updateTask({
        tenantId, taskId: prerequisite.id,
        changes: { status: "in_progress", priority: "high", assigneeUserId: assignedUserId }
    });
    assert.equal(updatedTask.assigneeUserId, assignedUserId);
    assert.equal(updatedTask.status, "in_progress");
    const completedPrerequisite = await runtimeRepository.completeTask({
        tenantId, taskId: prerequisite.id
    });
    assert.ok(completedPrerequisite.completedAt instanceof Date);
    const completedDependent = await runtimeRepository.completeTask({ tenantId, taskId: dependent.id });
    assert.ok(completedDependent.completedAt instanceof Date);

    const otherCaseId = randomUUID();
    const otherCaseTask = await independentTask(otherCaseId);
    await assert.rejects(independentTask(caseId, {
        dependsOnTaskIds: [otherCaseTask.id]
    }), { code: "TASK_DEPENDENCY_INVALID" });

    const cycleA = await independentTask(caseId);
    const cycleB = await independentTask(caseId);
    await runtimeRepository.updateTask({
        tenantId, taskId: cycleA.id,
        changes: { dependsOnTaskIds: [cycleB.id] }
    });
    await assert.rejects(runtimeRepository.updateTask({
        tenantId, taskId: cycleB.id,
        changes: { dependsOnTaskIds: [cycleA.id] }
    }), { code: "TASK_DEPENDENCY_CYCLE" });

    const deletedTask = await independentTask(caseId);
    assert.equal((await runtimeRepository.deleteTask({
        tenantId, taskId: deletedTask.id
    })).status, "cancelled");
});
