import { Navigate, NavLink, Route, Routes } from "react-router-dom";

import { useHealth } from "@/api/client";
import { QueryBoundary } from "@/components/StateViews";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { CampaignListPage } from "@/routes/CampaignListPage";
import { CreatorPage } from "@/routes/CreatorPage";
import { EditorPage } from "@/routes/EditorPage";
import { EDITOR_ROUTE } from "@/routes/paths";

function HealthBadge() {
  const query = useHealth();
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      Backend:{" "}
      <QueryBoundary query={query}>
        {(health) => <Badge variant="secondary">{health.status}</Badge>}
      </QueryBoundary>
    </div>
  );
}

function NavItem({ to, children }: { to: string; children: string }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cn(
          "rounded-md px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent",
          isActive
            ? "bg-accent text-accent-foreground"
            : "text-muted-foreground",
        )
      }
    >
      {children}
    </NavLink>
  );
}

export function App() {
  return (
    <>
      <header className="flex items-center justify-between border-b px-6 py-3">
        <nav className="flex gap-1">
          <NavItem to="/creator">Creator</NavItem>
          <NavItem to="/campaigns">Campaigns</NavItem>
        </nav>
        <HealthBadge />
      </header>
      <main className="mx-auto max-w-3xl p-6">
        <Routes>
          <Route path="/" element={<Navigate to="/campaigns" replace />} />
          <Route path="/creator" element={<CreatorPage />} />
          <Route path="/campaigns" element={<CampaignListPage />} />
          <Route path={EDITOR_ROUTE} element={<EditorPage />} />
        </Routes>
      </main>
    </>
  );
}
