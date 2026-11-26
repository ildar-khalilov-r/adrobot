import { NavLink, Route, Routes } from "react-router-dom";

import { useHealth } from "./api/client";
import { QueryBoundary } from "./components/StateViews";
import { CampaignListPage } from "./routes/CampaignListPage";
import { CreatorPage } from "./routes/CreatorPage";
import { EditorPage } from "./routes/EditorPage";

function HealthBadge() {
  const query = useHealth();
  return (
    <div className="health">
      Backend:{" "}
      <QueryBoundary query={query}>
        {(health) => <strong>{health.status}</strong>}
      </QueryBoundary>
    </div>
  );
}

export function App() {
  return (
    <>
      <header className="app-header">
        <nav>
          <NavLink to="/creator">Creator</NavLink>
          <NavLink to="/campaigns">Campaigns</NavLink>
          <NavLink to="/editor">Editor</NavLink>
        </nav>
        <HealthBadge />
      </header>
      <main>
        <Routes>
          <Route path="/" element={<CampaignListPage />} />
          <Route path="/creator" element={<CreatorPage />} />
          <Route path="/campaigns" element={<CampaignListPage />} />
          <Route path="/editor" element={<EditorPage />} />
        </Routes>
      </main>
    </>
  );
}
