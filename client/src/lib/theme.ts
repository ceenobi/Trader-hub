import { createContext, useContext } from "react";

export type Theme = "light" | "dark" | "system";

export const THEME_STORAGE_KEY = "ownashop-theme";

export const isTheme = (value: string | null): value is Theme =>
  value === "light" || value === "dark" || value === "system";

export type ThemeContextValue = {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
};

export const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside ThemeProvider");
  return context;
}
