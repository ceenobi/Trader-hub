import { AdminPageHeader } from "@/features/admin/components";
import WebhookEventsPanel from "@/features/admin/webhook-events-panel";

export default function AdminWebhookEventsPage() {
  return (
    <div className="space-y-6">
      <AdminPageHeader
        description="Filter every captured Paystack webhook delivery by outcome, event type, business, reference and date range. Reads are recorded in the admin audit trail."
        title="Webhook events"
      />
      <WebhookEventsPanel />
    </div>
  );
}
