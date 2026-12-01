import type {
  ApprovalRequest,
  CaseRecord,
  DocumentRecord,
  TaskRecord,
  User,
  Workflow,
} from "@/lib/resolve-store";
import type { RoleId } from "@/auth/types/auth.types";
import type { AttachmentRelationship } from "@/types/file.types";

export interface AuthorizationSnapshot {
  users: User[];
  roles: { id: string; name: string }[];
  userRoleAssignments: { userId: string; roleId: string }[];
  cases: CaseRecord[];
  tasks: TaskRecord[];
  workflows: Workflow[];
  approvals: ApprovalRequest[];
  documents: DocumentRecord[];
  attachmentRelationships: AttachmentRelationship[];
}
