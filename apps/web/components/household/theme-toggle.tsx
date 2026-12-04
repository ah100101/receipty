"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import {
  rememberedTheme,
  rememberTheme,
  resolvedThemePreference,
  syncThemeColorMeta,
  type Theme,
} from "@/lib/household/shell-preferences";

// Keeps every mounted toggle (desktop sidebar, mobile drawer, public footer) in sync with
// <html data-theme="...">, which the head script sets before the first paint.

const themeListeners = new Set<() => void>();
let mediaQuery: MediaQueryList | null = null;

function notifyThemeListeners() {
  for (const listener of themeListeners) listener();
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  syncThemeColorMeta(theme);
  notifyThemeListeners();
}

function handleSystemThemeChange(event: MediaQueryListEvent) {
  if (rememberedTheme() !== null) return;
  applyTheme(event.matches ? "dark" : "light");
}

function subscribeToTheme(listener: () => void) {
  themeListeners.add(listener);
  if (themeListeners.size === 1 && typeof window !== "undefined") {
    mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    mediaQuery.addEventListener("change", handleSystemThemeChange);
  }
  return () => {
    themeListeners.delete(listener);
    if (themeListeners.size === 0 && mediaQuery) {
      mediaQuery.removeEventListener("change", handleSystemThemeChange);
      mediaQuery = null;
    }
  };
}

function readDomTheme(): Theme | null {
  const value = document.documentElement.dataset.theme;
  return value === "dark" || value === "light" ? value : null;
}

function useActiveTheme(): Theme | null {
  useLayoutEffect(() => {
    // React development remounts can clear attributes set by the head script; restore them cleanly.
    const expected = resolvedThemePreference();
    if (readDomTheme() !== expected) applyTheme(expected);
  }, []);
  return useSyncExternalStore(subscribeToTheme, readDomTheme, () => null);
}

function toggleTheme() {
  const next: Theme = readDomTheme() === "dark" ? "light" : "dark";
  rememberTheme(next);
  applyTheme(next);
}

/**
 * Quiet light/dark toggle. CSS controls which icon/label shows from the first paint so there is no
 * flicker before hydration, while accessible labels update once hydrated.
 */
export function ThemeToggle({
  variant,
  collapsed = false,
  className,
}: {
  variant: "footer" | "nav";
  collapsed?: boolean;
  className?: string;
}) {
  const theme = useActiveTheme();
  const label = theme === null ? "Toggle dark mode" : theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  const tooltip = theme === "dark" ? "Light mode" : "Dark mode";

  if (variant === "footer") {
    return (
      <button
        type="button"
        className={className ? `theme-toggle ${className}` : "theme-toggle"}
        onClick={toggleTheme}
        aria-label={label}
        aria-pressed={theme === null ? undefined : theme === "dark"}
      >
        <Moon className="theme-show-in-light" size={15} aria-hidden="true" />
        <Sun className="theme-show-in-dark" size={15} aria-hidden="true" />
        <span className="theme-show-in-light">Dark mode</span>
        <span className="theme-show-in-dark">Light mode</span>
      </button>
    );
  }

  const button = (
    <button
      type="button"
      className={className ? `theme-toggle nav-theme-toggle ${className}` : "theme-toggle nav-theme-toggle"}
      onClick={toggleTheme}
      aria-label={label}
      title={collapsed ? undefined : tooltip}
      aria-pressed={theme === null ? undefined : theme === "dark"}
    >
      <Moon className="theme-show-in-light" size={18} aria-hidden="true" />
      <Sun className="theme-show-in-dark" size={18} aria-hidden="true" />
    </button>
  );

  return collapsed ? <SidebarMenuButton tooltip={tooltip} render={button} /> : button;
}
