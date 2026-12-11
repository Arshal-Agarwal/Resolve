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
    const documentResources = require("../src/runtime/documentResources.repository");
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
    const secondRuntimeStageResult = await repository.addStage({
        tenantId, workflowId: runtimeWorkflow.id, actorId,
        stage: { name: "Finish", description: "" }
    });
    const secondRuntimeStage = secondRuntimeStageResult.stages[1];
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
    const approvalTemplateResult = await repository.addNode({
        tenantId, workflowId: runtimeWorkflow.id, actorId
    }, runtimeStage.id, {
        kind: "approval",
        title: "Manager approval",
        parentId: null,
        config: { approver: { type: "user", id: assignedUserId } }
    });
    const approvalTemplateId = approvalTemplateResult.stages[0].nodes
        .find((node) => node.title === "Manager approval").id;
    await repository.activateWorkflow({ tenantId, workflowId: runtimeWorkflow.id, actorId });

    const caseId = randomUUID();
    const instanceRequest = {
        tenantId,
        caseId,
        workflowId: runtimeWorkflow.id,
        workflowVersion: 1,
        actorId,
        idempotencyKey: "initial-runtime-instance",
        approvalReasons: { [approvalTemplateId]: "Review the completed investigation" }
    };
    const instance = await runtimeRepository.createWorkflowInstance(instanceRequest);
    assert.equal((await runtimeRepository.createWorkflowInstance(instanceRequest)).id, instance.id);
    await assert.rejects(runtimeRepository.createWorkflowInstance({
        ...instanceRequest,
        approvalReasons: { [approvalTemplateId]: "Different approval reason" }
    }), { code: "WORKFLOW_IDEMPOTENCY_KEY_REUSED" });
    assert.equal(instance.workflowVersion, 1);
    assert.equal(instance.stageGate.requiredTasksComplete, false);
    const runtimeTasks = await runtimeRepository.listTasks({
        tenantId, caseId, page: 0, size: 20
    });
    assert.equal(runtimeTasks.content.length, 1);
    const templateTask = runtimeTasks.content[0];
    assert.deepEqual(await documentResources.getDocumentResource({
        tenantId,
        resourceType: "workflow_task",
        resourceId: templateTask.id
    }), {
        resourceType: "workflow_task",
        resourceId: templateTask.id,
        organizationId: tenantId,
        caseId,
        assigneeUserId: assignedUserId
    });
    assert.equal(await documentResources.getDocumentResource({
        tenantId,
        resourceType: "case_task",
        resourceId: templateTask.id
    }), null);
    assert.deepEqual(await documentResources.getDocumentResource({
        tenantId,
        resourceType: "workflow",
        resourceId: runtimeWorkflow.id
    }), {
        resourceType: "workflow",
        resourceId: runtimeWorkflow.id,
        organizationId: tenantId,
        caseId: null
    });
    assert.equal(templateTask.templateNodeId, templateNodeId);
    assert.equal(templateTask.title, "Template task");
    assert.equal(templateTask.assigneeUserId, assignedUserId);
    assert.ok(templateTask.dueDate instanceof Date);
    await assert.rejects(runtimeRepository.updateTask({
        tenantId,
        taskId: templateTask.id,
        changes: { requiredForStage: false }
    }), { code: "TASK_STAGE_GATE_IMMUTABLE" });
    const approvalRows = await pool.query(
        "SELECT id, status FROM runtime_approvals WHERE workflow_instance_id = $1",
        [instance.id]
    );
    assert.equal(approvalRows.rowCount, 1);
    assert.equal(approvalRows.rows[0].status, "pending");
    const approval = await runtimeRepository.getApproval(tenantId, approvalRows.rows[0].id);
    assert.deepEqual(await documentResources.getDocumentResource({
        tenantId,
        resourceType: "approval",
        resourceId: approval.id
    }), {
        resourceType: "approval",
        resourceId: approval.id,
        organizationId: tenantId,
        caseId
    });
    assert.equal(await documentResources.getDocumentResource({
        tenantId: randomUUID(),
        resourceType: "approval",
        resourceId: approval.id
    }), null);
    assert.equal(approval.requestedBy, actorId);
    assert.equal(approval.approverType, "user");
    assert.equal(approval.approverId, assignedUserId);
    assert.equal(approval.reason, "Review the completed investigation");
    const requestEvent = await pool.query(
        `SELECT topic, event_type, payload->'metadata'->>'approvalId' AS approval_id
           FROM workflow_event_outbox
          WHERE aggregate_id = $1 AND event_type = 'ApprovalRequested'`,
        [approval.id]
    );
    assert.deepEqual(requestEvent.rows, [{
        topic: "resolve.approval.requested",
        event_type: "ApprovalRequested",
        approval_id: approval.id
    }]);
    assert.equal((await runtimeRepository.listApprovals({
        tenantId, caseId, page: 0, size: 20
    })).totalElements, 1);

    const advanceRequest = (targetCaseId, overrides = {}) => ({
        tenantId,
        caseId: targetCaseId,
        workflowId: runtimeWorkflow.id,
        operationId: randomUUID(),
        requestedBy: actorId,
        expectedCaseVersion: 1,
        convictionNote: "Reviewed the current stage evidence",
        idempotencyKey: randomUUID(),
        ...overrides
    });
    const incompleteTaskAdvance = advanceRequest(caseId);
    await assert.rejects(
        runtimeRepository.advanceWorkflowStage(incompleteTaskAdvance),
        { code: "WORKFLOW_REQUIRED_TASKS_INCOMPLETE" }
    );
    await assert.rejects(runtimeRepository.checkCaseLifecycleEligibility({
        tenantId,
        caseId,
        workflowId: runtimeWorkflow.id,
        targetLifecycleState: "REVIEW"
    }), { code: "WORKFLOW_REQUIRED_TASKS_INCOMPLETE" });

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
    assert.deepEqual(await runtimeRepository.checkCaseLifecycleEligibility({
        tenantId,
        caseId,
        workflowId: runtimeWorkflow.id,
        targetLifecycleState: "REVIEW"
    }), { eligible: true });
    await assert.rejects(runtimeRepository.checkCaseLifecycleEligibility({
        tenantId,
        caseId,
        workflowId: runtimeWorkflow.id,
        targetLifecycleState: "APPROVED"
    }), { code: "WORKFLOW_APPROVALS_INCOMPLETE" });
    const pendingApprovalAdvance = advanceRequest(caseId);
    await assert.rejects(
        runtimeRepository.advanceWorkflowStage(pendingApprovalAdvance),
        { code: "WORKFLOW_APPROVALS_PENDING" }
    );
    const changesRequestKey = randomUUID();
    const changesRequested = await runtimeRepository.decideApproval({
        tenantId,
        approvalId: approval.id,
        actorId: assignedUserId,
        decision: "changes_requested",
        decisionNote: "Please address the missing evidence",
        idempotencyKey: changesRequestKey
    });
    assert.equal(changesRequested.status, "changes_requested");
    const approvalWithFeedback = await runtimeRepository.getApproval(tenantId, approval.id);
    assert.deepEqual(approvalWithFeedback.feedback.map((item) => item.feedbackText), [
        "Please address the missing evidence"
    ]);
    await assert.rejects(runtimeRepository.checkCaseLifecycleEligibility({
        tenantId,
        caseId,
        workflowId: runtimeWorkflow.id,
        targetLifecycleState: "APPROVED"
    }), { code: "WORKFLOW_APPROVALS_INCOMPLETE" });

    const submission = await runtimeRepository.createApprovalSubmission({
        tenantId,
        approvalId: approval.id,
        requesterUserId: actorId,
        requestText: "Updated evidence is attached."
    });
    assert.equal(submission.requestText, "Updated evidence is attached.");
    const reopenedApproval = await runtimeRepository.getApproval(tenantId, approval.id);
    assert.equal(reopenedApproval.status, "pending");
    assert.equal(reopenedApproval.requestSubmissions.length, 1);
    assert.equal(reopenedApproval.feedback.length, 1);
    const changesRequestedEvents = await pool.query(
        `SELECT topic, payload->'metadata'->>'feedbackText' AS feedback_text
           FROM workflow_event_outbox
          WHERE aggregate_id = $1 AND event_type = 'ApprovalChangesRequested'`,
        [approval.id]
    );
    assert.deepEqual(changesRequestedEvents.rows, [{
        topic: "resolve.approval.changes_requested",
        feedback_text: "Please address the missing evidence"
    }]);

    const approvedAfterResubmission = await runtimeRepository.decideApproval({
        tenantId,
        approvalId: approval.id,
        actorId: assignedUserId,
        decision: "approved",
        decisionNote: "Updated evidence verified",
        idempotencyKey: randomUUID()
    });
    assert.equal(approvedAfterResubmission.status, "approved");
    await assert.rejects(runtimeRepository.decideApproval({
        tenantId,
        approvalId: approval.id,
        actorId: assignedUserId,
        decision: "approved",
        decisionNote: "",
        idempotencyKey: randomUUID()
    }), { code: "APPROVAL_ALREADY_DECIDED" });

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
        pool.query("UPDATE runtime_tasks SET required_for_stage = false WHERE id = $1", [templateTask.id]),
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
        actorId,
        idempotencyKey: "next-runtime-instance",
        approvalReasons: { [approvalTemplateId]: "Review the updated investigation" }
    });
    const nextCaseTasks = await runtimeRepository.listTasks({
        tenantId, caseId: nextCaseInstance.caseId, page: 0, size: 20
    });
    assert.equal(nextCaseTasks.content[0].title, "Changed template task");
    const nextCaseTemplateTask = nextCaseTasks.content[0];
    await runtimeRepository.completeTask({
        tenantId, taskId: nextCaseTemplateTask.id
    });
    const nextCaseApproval = await runtimeRepository.listApprovals({
        tenantId, caseId: nextCaseInstance.caseId, page: 0, size: 20
    });
    assert.equal(nextCaseApproval.totalElements, 1);
    const approvedApproval = await runtimeRepository.decideApproval({
        tenantId,
        approvalId: nextCaseApproval.content[0].id,
        actorId: assignedUserId,
        decision: "approved",
        decisionNote: "Evidence verified",
        idempotencyKey: randomUUID()
    });
    assert.equal(approvedApproval.status, "approved");
    assert.deepEqual(await runtimeRepository.checkCaseLifecycleEligibility({
        tenantId,
        caseId: nextCaseInstance.caseId,
        workflowId: runtimeWorkflow.id,
        targetLifecycleState: "APPROVED"
    }), { eligible: true });
    await assert.rejects(runtimeRepository.checkCaseLifecycleEligibility({
        tenantId,
        caseId: nextCaseInstance.caseId,
        workflowId: runtimeWorkflow.id,
        targetLifecycleState: "RESOLVED"
    }), { code: "WORKFLOW_NOT_COMPLETE" });
    const approvalDecisionEvent = await pool.query(
        `SELECT topic, payload->'metadata'->>'decision' AS decision
           FROM workflow_event_outbox
          WHERE aggregate_id = $1 AND event_type = 'ApprovalCompleted'`,
        [approvedApproval.id]
    );
    assert.deepEqual(approvalDecisionEvent.rows, [{
        topic: "resolve.approval.completed",
        decision: "APPROVED"
    }]);
    const eligibleAdvance = advanceRequest(nextCaseInstance.caseId);
    const advanced = await runtimeRepository.advanceWorkflowStage(eligibleAdvance);
    assert.equal(advanced.workflowInstanceId, nextCaseInstance.id);
    assert.equal(advanced.stageId, secondRuntimeStage.id);
    assert.deepEqual(await runtimeRepository.advanceWorkflowStage(eligibleAdvance), advanced);
    const stageAdvanceEvents = await pool.query(
        `SELECT topic, event_type, payload->'metadata'->>'fromStageId' AS from_stage_id,
                payload->'metadata'->>'toStageId' AS to_stage_id
           FROM workflow_event_outbox
          WHERE aggregate_id = $1 AND event_type = 'WorkflowStageAdvanced'`,
        [nextCaseInstance.id]
    );
    assert.deepEqual(stageAdvanceEvents.rows, [{
        topic: "resolve.workflow.stageadvanced",
        event_type: "WorkflowStageAdvanced",
        from_stage_id: runtimeStage.id,
        to_stage_id: secondRuntimeStage.id
    }]);
    await assert.rejects(runtimeRepository.advanceWorkflowStage(advanceRequest(
        nextCaseInstance.caseId,
        { expectedCaseVersion: 1 }
    )), { code: "WORKFLOW_STAGE_VERSION_CONFLICT" });
    const completedWorkflow = await runtimeRepository.advanceWorkflowStage(advanceRequest(
        nextCaseInstance.caseId,
        { expectedCaseVersion: 2 }
    ));
    assert.equal((await runtimeRepository.getWorkflowInstance(tenantId, nextCaseInstance.id)).status, "completed");
    assert.deepEqual(await runtimeRepository.checkCaseLifecycleEligibility({
        tenantId,
        caseId: nextCaseInstance.caseId,
        workflowId: runtimeWorkflow.id,
        targetLifecycleState: "RESOLVED"
    }), { eligible: true });
    assert.equal(completedWorkflow.stageId, secondRuntimeStage.id);
    const allStageAdvanceEvents = await pool.query(
        `SELECT event_type
           FROM workflow_event_outbox
          WHERE aggregate_id = $1 AND event_type = 'WorkflowStageAdvanced'
          ORDER BY created_at, event_id`,
        [nextCaseInstance.id]
    );
    assert.equal(allStageAdvanceEvents.rowCount, 2);

    const concurrentCaseId = randomUUID();
    const concurrentInstance = await runtimeRepository.createWorkflowInstance({
        tenantId,
        caseId: concurrentCaseId,
        workflowId: runtimeWorkflow.id,
        workflowVersion: 2,
        actorId,
        idempotencyKey: "concurrent-runtime-instance",
        approvalReasons: { [approvalTemplateId]: "Review concurrent case" }
    });
    const concurrentTasks = await runtimeRepository.listTasks({
        tenantId, caseId: concurrentCaseId, page: 0, size: 20
    });
    await runtimeRepository.completeTask({
        tenantId, taskId: concurrentTasks.content[0].id
    });
    const concurrentApproval = await runtimeRepository.listApprovals({
        tenantId, caseId: concurrentCaseId, page: 0, size: 20
    });
    await runtimeRepository.decideApproval({
        tenantId,
        approvalId: concurrentApproval.content[0].id,
        actorId: assignedUserId,
        decision: "approved",
        decisionNote: "",
        idempotencyKey: randomUUID()
    });
    const concurrentRequests = [
        advanceRequest(concurrentCaseId),
        advanceRequest(concurrentCaseId)
    ];
    const concurrentResults = await Promise.allSettled(
        concurrentRequests.map((input) => runtimeRepository.advanceWorkflowStage(input))
    );
    assert.equal(concurrentResults.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(concurrentResults.filter((result) => result.status === "rejected").length, 1);
    assert.equal(concurrentResults.find((result) => result.status === "rejected").reason.code,
        "WORKFLOW_STAGE_VERSION_CONFLICT");

    const expiryCaseId = randomUUID();
    const expiryInstance = await runtimeRepository.createWorkflowInstance({
        tenantId,
        caseId: expiryCaseId,
        workflowId: runtimeWorkflow.id,
        workflowVersion: 2,
        actorId,
        idempotencyKey: "expiry-runtime-instance",
        approvalReasons: { [approvalTemplateId]: "Review expiring request" }
    });
    const expiryTasks = await runtimeRepository.listTasks({
        tenantId, caseId: expiryCaseId, page: 0, size: 20
    });
    await runtimeRepository.completeTask({
        tenantId, taskId: expiryTasks.content[0].id
    });
    const expiryTemplateApprovals = await runtimeRepository.listApprovals({
        tenantId, caseId: expiryCaseId, page: 0, size: 20
    });
    await runtimeRepository.decideApproval({
        tenantId,
        approvalId: expiryTemplateApprovals.content[0].id,
        actorId: assignedUserId,
        decision: "approved",
        decisionNote: "",
        idempotencyKey: randomUUID()
    });
    const expiringApproval = await runtimeRepository.createApproval({
        tenantId,
        caseId: expiryCaseId,
        actorId,
        input: {
            workflowInstanceId: expiryInstance.id,
            stageId: runtimeStage.id,
            title: "Short-lived approval",
            approver: { type: "user", id: assignedUserId },
            reason: "Confirm the final authorization",
            expiresAt: new Date(Date.now() + 300)
        }
    });
    await new Promise((resolve) => setTimeout(resolve, 350));
    assert.equal((await runtimeRepository.getApproval(
        tenantId, expiringApproval.id
    )).status, "expired");
    await assert.rejects(runtimeRepository.decideApproval({
        tenantId,
        approvalId: expiringApproval.id,
        actorId: assignedUserId,
        decision: "approved",
        decisionNote: "",
        idempotencyKey: randomUUID()
    }), { code: "APPROVAL_EXPIRED" });
    const expiryEvents = await pool.query(
        `SELECT topic, event_type, payload->'metadata'->>'decision' AS decision
           FROM workflow_event_outbox
          WHERE aggregate_id = $1
          ORDER BY created_at`,
        [expiringApproval.id]
    );
    assert.deepEqual(expiryEvents.rows.map((row) => [row.topic, row.event_type, row.decision]), [
        ["resolve.approval.requested", "ApprovalRequested", null],
        ["resolve.approval.completed", "ApprovalCompleted", "EXPIRED"]
    ]);
    await assert.rejects(runtimeRepository.advanceWorkflowStage(advanceRequest(
        expiryCaseId
    )), { code: "WORKFLOW_APPROVALS_EXPIRED" });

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
    assert.deepEqual(await documentResources.getDocumentResource({
        tenantId,
        resourceType: "case_task",
        resourceId: prerequisite.id
    }), {
        resourceType: "case_task",
        resourceId: prerequisite.id,
        organizationId: tenantId,
        caseId,
        assigneeUserId: null
    });
    assert.equal(await documentResources.getDocumentResource({
        tenantId,
        resourceType: "workflow_task",
        resourceId: prerequisite.id
    }), null);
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

    const deferredWorkflow = await repository.createWorkflow({
        tenantId, actorId, name: "Deferred approvals", description: ""
    });
    const deferredFirstStageResult = await repository.addStage({
        tenantId, workflowId: deferredWorkflow.id, actorId,
        stage: { name: "Intake", description: "" }
    });
    const deferredFirstStage = deferredFirstStageResult.stages[0];
    const deferredSecondStageResult = await repository.addStage({
        tenantId, workflowId: deferredWorkflow.id, actorId,
        stage: { name: "Review", description: "" }
    });
    const deferredSecondStage = deferredSecondStageResult.stages[1];
    await repository.addNode({
        tenantId, workflowId: deferredWorkflow.id, actorId
    }, deferredFirstStage.id, {
        kind: "approval",
        title: "Intake approval",
        parentId: null,
        config: { approver: { type: "user", id: assignedUserId } }
    });
    await repository.addNode({
        tenantId, workflowId: deferredWorkflow.id, actorId
    }, deferredSecondStage.id, {
        kind: "approval",
        title: "Review approval",
        parentId: null,
        config: { approver: { type: "user", id: assignedUserId } }
    });
    await repository.activateWorkflow({
        tenantId, workflowId: deferredWorkflow.id, actorId
    });
    const deferredCaseId = randomUUID();
    const deferredInstance = await runtimeRepository.createWorkflowInstance({
        tenantId,
        caseId: deferredCaseId,
        workflowId: deferredWorkflow.id,
        workflowVersion: 1,
        actorId,
        idempotencyKey: "deferred-approval-instance"
    });
    let deferredApprovals = await runtimeRepository.listApprovals({
        tenantId, caseId: deferredCaseId, page: 0, size: 20
    });
    assert.equal(deferredApprovals.totalElements, 1);
    assert.equal(deferredApprovals.content[0].stageId, deferredFirstStage.id);
    await runtimeRepository.decideApproval({
        tenantId,
        approvalId: deferredApprovals.content[0].id,
        actorId: assignedUserId,
        decision: "approved",
        decisionNote: "",
        idempotencyKey: randomUUID()
    });
    await runtimeRepository.advanceWorkflowStage({
        tenantId,
        caseId: deferredCaseId,
        workflowId: deferredWorkflow.id,
        operationId: randomUUID(),
        requestedBy: actorId,
        expectedCaseVersion: 1,
        convictionNote: "Intake is complete",
        idempotencyKey: randomUUID()
    });
    deferredApprovals = await runtimeRepository.listApprovals({
        tenantId, caseId: deferredCaseId, page: 0, size: 20
    });
    assert.equal(deferredApprovals.totalElements, 2);
    const reviewApproval = deferredApprovals.content.find(
        (approval) => approval.stageId === deferredSecondStage.id
    );
    assert.equal(reviewApproval.status, "pending");
    assert.match(reviewApproval.reason, /Workflow entered "Review"/);
    assert.deepEqual(
        (await runtimeRepository.getWorkflowInstance(tenantId, deferredInstance.id))
            .stageGate.pendingApprovalIds,
        [reviewApproval.id]
    );
});
