import { describe, expect, it } from "vitest";
import {
  THEME_STORAGE_KEY,
  ThemeContext,
  isTheme,
} from "./theme";

describe("theme helpers", () => {
  it("only accepts known theme values", () => {
    expect(THEME_STORAGE_KEY).toBe("ownashop-theme");
    expect(isTheme("light")).toBe(true);
    expect(isTheme("dark")).toBe(true);
    expect(isTheme("system")).toBe(true);
    expect(isTheme("auto")).toBe(false);
    expect(isTheme(null)).toBe(false);
    expect(isTheme("")).toBe(false);
  });

  it("starts with no provider value", () => {
    expect(ThemeContext).toBeTruthy();
  });
});
