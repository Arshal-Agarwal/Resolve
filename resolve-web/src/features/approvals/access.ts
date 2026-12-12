import type { CaseRecord } from "@/lib/resolve-store";

type ApprovalRequestCandidate = Pick<CaseRecord, "id"> &
  Partial<Pick<CaseRecord, "workflowInstanceId" | "currentStageId">>;

export function getRequestableApprovalCases<T extends ApprovalRequestCandidate>(
  cases: readonly T[],
  canAccessCase: (caseId: string) => boolean,
  canRequestApproval: boolean,
): T[] {
  if (!canRequestApproval) return [];
  return cases.filter(
    (caseRecord) =>
      Boolean(caseRecord.workflowInstanceId && caseRecord.currentStageId) &&
      canAccessCase(caseRecord.id),
  );
}
