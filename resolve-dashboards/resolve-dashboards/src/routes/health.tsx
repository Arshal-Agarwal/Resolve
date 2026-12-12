import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/features/operations/shared";
import Dashboard from "@/features/operations/health";
export const Route = createFileRoute("/health")({ component: Page });
function Page() {
  return (
    <Workspace area="health">
      <Dashboard />
    </Workspace>
  );
}
