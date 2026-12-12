import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/features/operations/shared";
import Dashboard from "@/features/operations/soc";
export const Route = createFileRoute("/soc")({ component: Page });
function Page() {
  return (
    <Workspace area="soc">
      <Dashboard />
    </Workspace>
  );
}
