import { SearchX } from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import EmptyState from "@/components/ui/empty-state";

export default function AdminNotFoundPage() {
  return (
    <div className="space-y-6">
      <EmptyState
        action={
          <ButtonLink className="h-11 rounded-full" to="/admin/overview">
            Back to overview
          </ButtonLink>
        }
        description="That admin address does not exist. Pick a section from the navigation to continue."
        icon={SearchX}
        title="Admin page not found"
      />
    </div>
  );
}
