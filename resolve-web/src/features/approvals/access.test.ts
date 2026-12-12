import { describe, expect, it } from "vitest";
import { getRequestableApprovalCases } from "./access";

const activeCase = {
  id: "case-active",
  workflowInstanceId: "instance-1",
  currentStageId: "stage-1",
};

describe("getRequestableApprovalCases", () => {
  it("only returns active workflow cases accessible to a requester with permission", () => {
    const inaccessible = { ...activeCase, id: "case-inaccessible" };
    const noActiveStage = { id: "case-no-stage", workflowInstanceId: "instance-1" };
    const noInstance = { id: "case-no-instance", currentStageId: "stage-1" };

    expect(
      getRequestableApprovalCases(
        [activeCase, inaccessible, noActiveStage, noInstance],
        (id) => id !== inaccessible.id,
        true,
      ),
    ).toEqual([activeCase]);
    expect(getRequestableApprovalCases([activeCase], () => true, false)).toEqual([]);
  });
});
