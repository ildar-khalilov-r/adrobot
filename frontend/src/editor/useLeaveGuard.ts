import { useEffect } from "react";
import { useBlocker } from "react-router-dom";

import { useLanguage } from "@/i18n/language";

const MESSAGE = "You have unsaved changes. Leave without saving?";

/**
 * Asks before the user leaves with `dirty` set: in-app navigation through the router and closing
 * or reloading the tab through the browser.
 *
 * IMPORTANT: `useBlocker` needs a data router (`createBrowserRouter`), not `BrowserRouter`.
 */
export function useLeaveGuard(dirty: boolean) {
  const { t } = useLanguage();
  const blocker = useBlocker(dirty);

  useEffect(() => {
    if (blocker.state === "blocked") {
      if (window.confirm(t(MESSAGE))) {
        blocker.proceed();
      } else {
        blocker.reset();
      }
    }
  }, [blocker, t]);

  useEffect(() => {
    if (!dirty) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}
