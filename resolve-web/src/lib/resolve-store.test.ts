import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "@/services/backendApi";
import { getWorkflowStageIndex, persistWorkflowStages, type Workflow } from "@/lib/resolve-store";

vi.mock("@/services/backendApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/backendApi")>();
  return { ...actual, apiRequest: vi.fn() };
});

const apiRequestMock = vi.mocked(apiRequest);

describe("getWorkflowStageIndex", () => {
  it("uses the current stage ID and treats stage order as zero-based", () => {
    const workflow: Workflow = {
      id: "workflow-1",
      name: "Review",
      description: "",
      status: "active",
      stages: [
        { id: "stage-1", name: "Intake", description: "", nodes: [] },
        { id: "stage-2", name: "Approval", description: "", nodes: [] },
      ],
      createdAt: "",
    };

    expect(getWorkflowStageIndex(workflow, { id: "stage-2", order: 0 })).toBe(1);
  });

  it("falls back to the zero-based order when the pinned stage ID is not in the workflow", () => {
    const workflow: Workflow = {
      id: "workflow-1",
      name: "Review",
      description: "",
      status: "active",
      stages: [{ id: "new-stage-1", name: "Intake", description: "", nodes: [] }],
      createdAt: "",
    };

    expect(getWorkflowStageIndex(workflow, { id: "pinned-stage-2", order: 1 })).toBe(1);
  });
});

describe("persistWorkflowStages", () => {
  beforeEach(() => {
    apiRequestMock.mockReset();
  });

  it("returns the persisted ID for a newly-created node", async () => {
    const workflowId = "11111111-1111-4111-8111-111111111111";
    const stageId = "temporary-stage";
    const persistedStageId = "22222222-2222-4222-8222-222222222222";
    const nodeId = "temporary-node";
    const persistedNodeId = "33333333-3333-4333-8333-333333333333";

    apiRequestMock.mockImplementation(
      async <T>(
        _service:
          | "authentication"
          | "organization"
          | "rbac"
          | "userTeam"
          | "cases"
          | "workflows"
          | "documents"
          | "audit"
          | "notifications"
          | "composition",
        path: string,
        _token: string,
        options?: { method?: string; body?: unknown; headers?: HeadersInit; signal?: AbortSignal },
      ) => {
        let response: unknown = {};
        if (path.endsWith("/stages") && options?.method === "POST") {
          response = { stages: [{ id: persistedStageId }] };
        } else if (path.endsWith("/nodes") && options?.method === "POST") {
          response = {
            stages: [{ id: persistedStageId, nodes: [{ id: persistedNodeId }] }],
          };
        }
        return response as T;
      },
    );

    const nodeIds = await persistWorkflowStages(
      workflowId,
      [],
      [
        {
          id: stageId,
          name: "Review",
          description: "",
          nodes: [
            {
              id: nodeId,
              kind: "task",
              title: "Gather evidence",
              parentId: null,
              config: { description: "", required: false, priority: "medium" },
            },
          ],
        },
      ],
      "access-token",
    );

    expect(nodeIds[`${stageId}:${nodeId}`]).toBe(persistedNodeId);
  });
});
