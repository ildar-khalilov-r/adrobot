import { EmptyState } from "@/components/StateViews";

export function CampaignListPage() {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Campaigns</h1>
      <EmptyState message="The campaign list lands in phase 2." />
    </section>
  );
}
