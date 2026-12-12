import { createFileRoute } from "@tanstack/react-router";
import { LocalPreviewLayout } from "@/features/dashboards/LocalPreviewLayout";
import { HealthPreview } from "@/features/dashboards/OperationsPreviews";

export const Route = createFileRoute("/health")({ component: HealthDashboardPreview });

function HealthDashboardPreview() {
  return (
    <LocalPreviewLayout
      path="/health"
      title="Service health"
      description="Review sample service readiness, dependency and probe history details."
    >
      <HealthPreview />
    </LocalPreviewLayout>
  );
}
