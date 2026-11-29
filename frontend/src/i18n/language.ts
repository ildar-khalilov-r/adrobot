import { createContext, useContext } from "react";

import { translator, type Language } from "./messages";

export const LanguageContext = createContext<Language>("en");

export function useLanguage() {
  const language = useContext(LanguageContext);
  return { language, t: translator(language) };
}
