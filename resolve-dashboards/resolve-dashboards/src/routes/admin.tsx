import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/features/operations/shared";
import Dashboard from "@/features/operations/admin";
export const Route = createFileRoute("/admin")({ component: Page });
function Page() {
  return (
    <Workspace area="admin">
      <Dashboard />
    </Workspace>
  );
}
