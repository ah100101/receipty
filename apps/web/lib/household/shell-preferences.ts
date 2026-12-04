import { printerColors } from "@receipty/shared/printer-identity";

// The accent colour and the collapsed sidebar are remembered in cookies, so a full load paints them
// before the navigation arrives. Nothing on the server reads them, so pages stay prerendered. Next's
// guide: Preventing flash before hydration, "Storing the theme in a cookie".

const accentCookie = "receipty.accent";
const sidebarCookie = "receipty.sidebar";
const oneYearInSeconds = 365 * 24 * 60 * 60;

/** Runs in <head> before the first paint. Copies both remembered values onto <html>, where the stylesheet reads them. */
export const shellPreferencesScript =
  "(function(){try{var h=document.documentElement;" +
  'document.cookie.split("; ").forEach(function(pair){var p=pair.split("=");' +
  `if(p[0]===${JSON.stringify(accentCookie)}&&${JSON.stringify(printerColors)}.indexOf(p[1])>=0)h.setAttribute("data-accent",p[1]);` +
  `if(p[0]===${JSON.stringify(sidebarCookie)}&&p[1]==="collapsed")h.setAttribute("data-sidebar","collapsed")` +
  "})}catch(e){}})()";

function writeCookie(name: string, value: string | null) {
  document.cookie =
    value === null
      ? `${name}=; path=/; max-age=0; SameSite=Lax`
      : `${name}=${value}; path=/; max-age=${oneYearInSeconds}; SameSite=Lax`;
}

/** Remembers the viewer's accent for the next full load. Null forgets it, for someone signed out. The head script ignores a colour it doesn't know. */
export function rememberViewerAccent(color: string | null) {
  writeCookie(accentCookie, color);
}

export function sidebarRemembersCollapsed() {
  return document.cookie.split("; ").includes(sidebarCookie + "=collapsed");
}

export function rememberSidebarCollapsed(collapsed: boolean) {
  writeCookie(sidebarCookie, collapsed ? "collapsed" : null);
}
