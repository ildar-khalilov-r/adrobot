import { useLayoutEffect, useState } from "react";
import { Navigate, NavLink, Route, Routes } from "react-router-dom";

import { useHealth } from "@/api/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LanguageContext, useLanguage } from "@/i18n/language";
import { translator, type Language } from "@/i18n/messages";
import { cn } from "@/lib/utils";
import { CampaignListPage } from "@/routes/CampaignListPage";
import { CreatorPage } from "@/routes/CreatorPage";
import { EditorPage } from "@/routes/EditorPage";
import { EDITOR_ROUTE } from "@/routes/paths";

const THEME_STORAGE_KEY = "adrobot-theme";
const LIGHT_THEME = "light";
const DARK_THEME = "dark";

type Theme = typeof LIGHT_THEME | typeof DARK_THEME;

function ThemeSwitch() {
  const { t } = useLanguage();
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === DARK_THEME
        ? DARK_THEME
        : LIGHT_THEME;
    } catch {
      return LIGHT_THEME;
    }
  });

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={theme === DARK_THEME}
      className="group inline-flex min-h-8 items-center gap-2 rounded-md text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      onClick={() => {
        const selected = theme === DARK_THEME ? LIGHT_THEME : DARK_THEME;
        setTheme(selected);
        try {
          localStorage.setItem(THEME_STORAGE_KEY, selected);
        } catch {
          // NOTE: The in-memory theme still works when browser storage is unavailable.
        }
      }}
    >
      {t("Dark mode")}
      <span
        aria-hidden="true"
        className="inline-flex h-5 w-9 items-center rounded-full border border-muted-foreground bg-muted p-0.5 group-aria-checked:border-primary group-aria-checked:bg-primary"
      >
        <span className="size-3.5 rounded-full bg-muted-foreground motion-safe:transition-transform group-aria-checked:translate-x-4 group-aria-checked:bg-primary-foreground" />
      </span>
    </button>
  );
}

function HealthStatus() {
  const { t } = useLanguage();
  const { status } = useHealth();
  if (status === "pending") {
    return <Badge variant="secondary">{t("checking…")}</Badge>;
  }
  return status === "success" ? (
    <Badge variant="success">{t("ok")}</Badge>
  ) : (
    <Badge variant="destructive">{t("offline")}</Badge>
  );
}

function HealthBadge() {
  const { t } = useLanguage();
  return (
    <div
      role="status"
      className="flex items-center gap-2 text-sm text-muted-foreground"
    >
      {t("Backend:")} <HealthStatus />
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

const LANGUAGE_STORAGE_KEY = "adrobot-language";
const LANGUAGES = [
  { code: "en", label: "EN", name: "English" },
  { code: "ru", label: "RU", name: "Русский" },
] as const;

export function App() {
  const [language, setLanguage] = useState<Language>(() => {
    try {
      return localStorage.getItem(LANGUAGE_STORAGE_KEY) === "ru" ? "ru" : "en";
    } catch {
      return "en";
    }
  });

  useLayoutEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  function selectLanguage(next: Language) {
    setLanguage(next);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
    } catch {
      // NOTE: Language selection still works for this session without storage.
    }
  }

  const t = translator(language);
  return (
    <LanguageContext value={language}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-6">
        <nav className="flex gap-1">
          <NavItem to="/creator">{t("Creator")}</NavItem>
          <NavItem to="/campaigns">{t("Campaigns")}</NavItem>
        </nav>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2 sm:gap-3">
          <HealthBadge />
          <ThemeSwitch />
          <div
            role="group"
            aria-label={t("Language")}
            className="inline-flex rounded-md border p-0.5"
          >
            {LANGUAGES.map(({ code, label, name }) => (
              <Button
                key={code}
                type="button"
                variant={code === language ? "default" : "ghost"}
                size="sm"
                className="h-7 px-2"
                lang={code}
                aria-label={name}
                aria-pressed={code === language}
                onClick={() => selectLanguage(code)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-3xl p-6">
        <Routes>
          <Route path="/" element={<Navigate to="/campaigns" replace />} />
          <Route path="/creator" element={<CreatorPage />} />
          <Route path="/campaigns" element={<CampaignListPage />} />
          <Route path={EDITOR_ROUTE} element={<EditorPage />} />
        </Routes>
      </main>
    </LanguageContext>
  );
}
