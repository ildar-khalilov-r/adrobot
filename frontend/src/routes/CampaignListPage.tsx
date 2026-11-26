import { EmptyState } from "../components/StateViews";

export function CampaignListPage() {
  return (
    <section>
      <h1>Campaigns</h1>
      <EmptyState message="The campaign list lands in phase 2." />
    </section>
  );
}
