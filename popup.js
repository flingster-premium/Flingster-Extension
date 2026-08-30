/**
 * popup.js — Flingster Member Access Extension
 *
 * WORKER_URL is the access endpoint the extension POSTs the access code to.
 * Point this at your backend:
 *   - Local dev  : http://localhost:8787
 *   - Production : your hosted backend URL (the Cloudflare Worker equivalent)
 */
const WORKER_URL = "http://localhost:8787";

const COOKIE_NAME  = "Member";          // adjust if Flingster uses a different name
const COOKIE_DOMAIN = ".flingster.com";
const EXPIRY_ALARM  = "member-expiry";  // auto-logout timer name (see background.js)
/* ── DOM refs ─────────────────────────────────────────────── */
const passwordInput = document.getElementById("passwordInput");
const toggleVis     = document.getElementById("toggleVis");
const rememberCheck = document.getElementById("rememberCheck");
const authBtn       = document.getElementById("authBtn");
const clearBtn      = document.getElementById("clearBtn");
const messageEl     = document.getElementById("message");
const messageText   = document.getElementById("messageText");
const statusPill    = document.getElementById("statusPill");
const statusText    = document.getElementById("statusText");
const cookieInfo    = document.getElementById("cookieInfo");
const expireDisplay = document.getElementById("expireDisplay");

/* ── Init ─────────────────────────────────────────────────── */
document.addEventListener("DOMContentLoaded", async () => {
  // Restore saved password if any
  const saved = await getSaved();
  if (saved) {
    passwordInput.value = saved;
    rememberCheck.checked = true;
  }

  // Check if a cookie is already set
  const existing = await getCookie();
  if (existing) {
    setStatus("active", "Active");
    showCookieInfo("(existing)");
  }

  // Focus
  passwordInput.focus();
});

/* ── Toggle password visibility ───────────────────────────── */
toggleVis.addEventListener("click", () => {
  const isHidden = passwordInput.type === "password";
  passwordInput.type = isHidden ? "text" : "password";
  toggleVis.querySelector("svg").style.opacity = isHidden ? "0.4" : "1";
});

/* ── Enter key ────────────────────────────────────────────── */
passwordInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") authBtn.click();
});

/* ── Authenticate ─────────────────────────────────────────── */
authBtn.addEventListener("click", async () => {
  const password = passwordInput.value.trim();
  if (!password) {
    showMessage("error", "Please enter your password.");
    return;
  }

  setLoading(true);
  clearMessage();
  setStatus("idle", "Fetching…");

  let data;
  try {
    const res = await fetch(WORKER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });

    data = await res.json();

    if (!res.ok || !data.success) {
      throw new Error(data.error || "Authentication failed");
    }
  } catch (err) {
    showMessage("error", err.message || "Network error — check your connection.");
    setStatus("idle", "Idle");
    setLoading(false);
    return;
  }

  // Save password if remember checked
  if (rememberCheck.checked) {
    await chrome.storage.local.set({ savedPassword: password });
  } else {
    await chrome.storage.local.remove("savedPassword");
  }

  // Set cookie
  const expiresMs = parseExpireToMs(data.expire);
  try {
    await chrome.cookies.set({
      url:            "https://flingster.com",
      domain:         COOKIE_DOMAIN,
      name:           COOKIE_NAME,
      value:          data.token,
      path:           "/",
      secure:         true,
      sameSite:       "no_restriction",
      expirationDate: expiresMs ? expiresMs / 1000 : undefined,
    });
  } catch (err) {
    showMessage("error", "Token received but cookie set failed: " + err.message);
    setLoading(false);
    return;
  }

  // Schedule auto-logout at the slot's end time. The background service worker
  // removes the Member cookie when this fires, even if the popup is closed.
  try {
    await chrome.alarms.clear(EXPIRY_ALARM);
    if (expiresMs && expiresMs > Date.now()) {
      await chrome.alarms.create(EXPIRY_ALARM, { when: expiresMs });
    }
  } catch (err) {
    console.warn("Could not schedule auto-logout alarm:", err);
  }

  setLoading(false);
  setStatus("active", "Active");
  showMessage("success", "Cookie set! Session active — auto-logout at expiry.");
  showCookieInfo(data.expire);
});

/* ── Clear session ────────────────────────────────────────── */
clearBtn.addEventListener("click", async () => {
  const removed = await clearMemberCookies();
  try {
    await chrome.alarms.clear(EXPIRY_ALARM);
  } catch (err) {
    console.warn("Could not clear auto-logout alarm:", err);
  }
  await chrome.storage.local.remove("savedPassword");
  passwordInput.value = "";
  rememberCheck.checked = false;
  cookieInfo.classList.remove("visible");
  setStatus("idle", "Idle");

  if (removed > 0) {
    showMessage("success", `Session cleared. Removed ${removed} cookie${removed > 1 ? "s" : ""}.`);
  } else {
    showMessage("success", "No active Flingster cookie found — already clear.");
  }
});

/**
 * Remove every `Member` cookie on any flingster.com domain.
 *
 * chrome.cookies.remove needs a URL that exactly matches how the cookie was
 * stored (scheme/secure, host, path). A cookie set with domain ".flingster.com"
 * won't reliably be removed by a bare "https://flingster.com" url. So we look up
 * the real cookies with getAll and rebuild each one's exact url before removing.
 * Returns the number of cookies removed.
 */
async function clearMemberCookies() {
  let cookies = [];
  try {
    cookies = await chrome.cookies.getAll({ name: COOKIE_NAME });
  } catch (err) {
    console.error("[clear] getAll failed:", err);
  }

  const flingster = cookies.filter((c) => c.domain.includes("flingster.com"));
  let removed = 0;

  for (const c of flingster) {
    const host = c.domain.replace(/^\./, ""); // ".flingster.com" -> "flingster.com"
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
      console.error("[clear] remove failed for", url, err);
    }
  }

  return removed;
}

/* ── Helpers ──────────────────────────────────────────────── */

function setLoading(on) {
  authBtn.disabled = on;
  authBtn.classList.toggle("loading", on);
}

function setStatus(type, label) {
  statusPill.className = "status-pill" + (type === "active" ? " active" : "");
  statusText.textContent = label;
}

function showMessage(type, text) {
  messageEl.className = "message " + type;
  messageText.textContent = text;
  // scroll into view gently
  messageEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function clearMessage() {
  messageEl.className = "message";
}

function showCookieInfo(expire) {
  cookieInfo.classList.add("visible");
  expireDisplay.textContent = expire || "—";
}

async function getSaved() {
  const result = await chrome.storage.local.get("savedPassword");
  return result.savedPassword || null;
}

async function getCookie() {
  try {
    const cookie = await chrome.cookies.get({ url: "https://flingster.com", name: COOKIE_NAME });
    return cookie ? cookie.value : null;
  } catch {
    return null;
  }
}

/**
 * Parse "DD-MM-YYYY-HH-mm-ss" → milliseconds since epoch
 */
function parseExpireToMs(str) {
  if (!str) return null;
  const parts = str.split("-");
  if (parts.length < 3) return null;
  const [dd, mm, yyyy, HH = "00", min = "00", ss = "00"] = parts;
  const d = new Date(`${yyyy}-${mm}-${dd}T${HH}:${min}:${ss}`);
  return isNaN(d) ? null : d.getTime();
}
