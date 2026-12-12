import { createFileRoute } from "@tanstack/react-router";
import { LocalPreviewLayout } from "@/features/dashboards/LocalPreviewLayout";
import { SocPreview } from "@/features/dashboards/OperationsPreviews";

export const Route = createFileRoute("/soc")({ component: SocDashboardPreview });

function SocDashboardPreview() {
  return (
    <LocalPreviewLayout
      path="/soc"
      title="Security operations"
      description="Search and inspect a realistic-looking sample event stream."
    >
      <SocPreview />
    </LocalPreviewLayout>
  );
}
