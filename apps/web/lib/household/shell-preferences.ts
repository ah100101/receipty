import { printerColors } from "@receipty/shared/printer-identity";

// The accent colour, collapsed sidebar and theme are remembered in cookies, so a full load paints
// them before React hydrates. Those stay client-only so static shells remain prerendered; the
// browser's time zone is also remembered in a cookie so dynamic chat renders can mint a ready token.
// Next's guide: Preventing flash before hydration, "Storing the theme in a cookie".

export type Theme = "light" | "dark";

export const lightThemeColor = "#f1ede4";
export const darkThemeColor = "#151412";

const accentCookie = "receipty.accent";
const sidebarCookie = "receipty.sidebar";
const themeCookie = "receipty.theme";
export const timeZoneCookie = "receipty.tz";
const oneYearInSeconds = 365 * 24 * 60 * 60;

/** Runs in <head> before the first paint. Copies remembered preferences and resolved theme onto <html>, and stores the browser's IANA time zone. */
export const shellPreferencesScript =
  "(function(){try{var h=document.documentElement,t=null,tz=null;" +
  'document.cookie.split("; ").forEach(function(pair){var p=pair.split("=");' +
  `if(p[0]===${JSON.stringify(accentCookie)}&&${JSON.stringify(printerColors)}.indexOf(p[1])>=0)h.setAttribute("data-accent",p[1]);` +
  `if(p[0]===${JSON.stringify(sidebarCookie)}&&p[1]==="collapsed")h.setAttribute("data-sidebar","collapsed");` +
  `if(p[0]===${JSON.stringify(themeCookie)}&&(p[1]==="light"||p[1]==="dark"))t=p[1];` +
  `if(p[0]===${JSON.stringify(timeZoneCookie)})tz=p[1]` +
  "});" +
  'var btz=Intl.DateTimeFormat().resolvedOptions().timeZone;' +
  `if(btz&&encodeURIComponent(btz)!==tz)document.cookie=${JSON.stringify(timeZoneCookie)}+"="+encodeURIComponent(btz)+"; path=/; max-age=${oneYearInSeconds}; SameSite=Lax";` +
  'var r=t||(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");' +
  'h.setAttribute("data-theme",r);' +
  `if(t){var c=r==="dark"?${JSON.stringify(darkThemeColor)}:${JSON.stringify(lightThemeColor)};` +
  'document.querySelectorAll(\'meta[name="theme-color"]\').forEach(function(m){m.setAttribute("content",c)})}' +
  "}catch(e){}})()";

function writeCookie(name: string, value: string | null) {
  document.cookie =
    value === null
      ? `${name}=; path=/; max-age=0; SameSite=Lax`
      : `${name}=${value}; path=/; max-age=${oneYearInSeconds}; SameSite=Lax`;
}

function readCookie(name: string): string | null {
  const prefix = name + "=";
  for (const pair of document.cookie.split("; ")) {
    if (pair.startsWith(prefix)) return pair.slice(prefix.length);
  }
  return null;
}

/** Remembers the viewer's accent for the next full load and keeps <html data-accent> in sync across SPA navigations. */
export function rememberViewerAccent(color: string | null) {
  writeCookie(accentCookie, color);
  if (typeof document === "undefined") return;
  if (color && (printerColors as readonly string[]).includes(color)) {
    document.documentElement.dataset.accent = color;
  } else {
    delete document.documentElement.dataset.accent;
  }
}

export function sidebarRemembersCollapsed() {
  return readCookie(sidebarCookie) === "collapsed";
}

export function rememberSidebarCollapsed(collapsed: boolean) {
  writeCookie(sidebarCookie, collapsed ? "collapsed" : null);
}

/** Explicit theme choice from the cookie, or null when following the system preference. */
export function rememberedTheme(): Theme | null {
  const saved = readCookie(themeCookie);
  return saved === "light" || saved === "dark" ? saved : null;
}

export function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function resolvedThemePreference(): Theme {
  return rememberedTheme() ?? (systemPrefersDark() ? "dark" : "light");
}

export function rememberTheme(theme: Theme) {
  writeCookie(themeCookie, theme);
}

/** Keeps the browser chrome / PWA status bar colour aligned with the active theme. */
export function syncThemeColorMeta(theme: Theme) {
  const color = theme === "dark" ? darkThemeColor : lightThemeColor;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", color);
  }
}
