/**
 * background.js — service worker.
 *
 * Handles the auto-logout timer. When the popup authenticates, it schedules an
 * alarm at the slot's end time. When that alarm fires (even if the popup is
 * closed), we remove the Member cookie so the session ends on this machine when
 * the booked window is over.
 *
 * NOTE: this is client-side enforcement. It removes the cookie from THIS
 * browser at slot end. It does not revoke the session on Flingster's servers,
 * and if a flingster.com tab is open and active the site may re-issue the
 * cookie. For hard, server-side expiry you'd need control of the upstream
 * session (e.g. pool mode with per-slot accounts + a real logout call).
 */
const COOKIE_NAME = "Member";
const EXPIRY_ALARM = "member-expiry";

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === EXPIRY_ALARM) {
    clearMemberCookies().then((n) =>
      console.log(`[bg] slot ended — removed ${n} Member cookie(s)`)
    );
  }
});

/**
 * Remove every Member cookie on any flingster.com domain, rebuilding each
 * cookie's exact URL from its stored domain/path/secure so removal is reliable.
 */
async function clearMemberCookies() {
  let cookies = [];
  try {
    cookies = await chrome.cookies.getAll({ name: COOKIE_NAME });
  } catch (err) {
    console.error("[bg] getAll failed:", err);
  }

  const flingster = cookies.filter((c) => c.domain.includes("flingster.com"));
  let removed = 0;

  for (const c of flingster) {
    const host = c.domain.replace(/^\./, "");
    const scheme = c.secure ? "https" : "http";
    const url = `${scheme}://${host}${c.path || "/"}`;
    try {
      const res = await chrome.cookies.remove({
        url,
        name: c.name,
        storeId: c.storeId,
      });
      if (res) removed++;
    } catch (err) {
      console.error("[bg] remove failed for", url, err);
    }
  }
  return removed;
}
