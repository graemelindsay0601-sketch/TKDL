/**
 * Problems players hit, sent to Admin › Problems (Graeme, 22 Dec 2026): screen crashes, script errors,
 * and saves that failed (a write to the server that errored or never got there). Offline failures
 * are kept on the device and sent once it's back online, so a dead spot at work still gets recorded.
 * Small and quiet: one report per distinct problem per page load, at most 20 per load, never blocking.
 */
type Kind = "crash" | "error" | "save_failed";
type Report = { kind: Kind; message: string; where: string; detail?: string; offline?: boolean; at: string };

const QUEUE = "tkdl:problem-queue";
const seen = new Set<string>();
let sent = 0;

function device(): string {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? (/Mobile/.test(ua) ? "Android phone" : "Android tablet") : /iPad/.test(ua) ? "iPad" : /iPhone/.test(ua) ? "iPhone" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "Other";
  const br = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Chrome\//.test(ua) ? `Chrome ${/Chrome\/(\d+)/.exec(ua)?.[1] ?? ""}` : /Safari\//.test(ua) ? "Safari" : /Firefox\//.test(ua) ? "Firefox" : "browser";
  return `${os} · ${br} · ${window.innerWidth}×${window.innerHeight}`;
}

function queue(): Report[] { try { return JSON.parse(localStorage.getItem(QUEUE) ?? "[]"); } catch { return []; } }
function saveQueue(q: Report[]) { try { localStorage.setItem(QUEUE, JSON.stringify(q.slice(-20))); } catch { /* storage full or blocked */ } }

async function send(r: Report): Promise<boolean> {
  try {
    const res = await realFetch("/api/problems", { method: "POST", credentials: "include", keepalive: true, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...r, device: device() }) });
    return res.ok || res.status === 429 || res.status === 400; // 4xx: don't keep retrying it
  } catch { return false; }
}

export function reportProblem(kind: Kind, message: string, detail?: string): void {
  try {
    const where = location.pathname;
    const key = `${kind}|${message}|${where}`;
    if (seen.has(key) || sent >= 20) return;
    seen.add(key); sent += 1;
    const r: Report = { kind, message: String(message).slice(0, 300), where, detail: detail?.slice(0, 1500), offline: !navigator.onLine, at: new Date().toISOString() };
    if (!navigator.onLine) { saveQueue([...queue(), r]); return; }
    void send(r).then(ok => { if (!ok) saveQueue([...queue(), r]); });
  } catch { /* reporting must never break the app */ }
}

async function flush() {
  const q = queue(); if (!q.length || !navigator.onLine) return;
  saveQueue([]);
  const left: Report[] = [];
  for (const r of q) if (!(await send(r))) left.push(r);
  if (left.length) saveQueue([...left, ...queue()]);
}

const realFetch: typeof fetch = window.fetch.bind(window);

/** Call once at start-up. */
export function installProblemReporting(): void {
  window.addEventListener("error", e => {
    // Images, scripts and fonts that didn't load aren't errors in the app itself.
    if (!(e instanceof ErrorEvent) || !e.message) return;
    if (/ResizeObserver loop/.test(e.message)) return;
    reportProblem("error", e.message, `${e.filename ?? ""}:${e.lineno ?? ""}\n${e.error?.stack ?? ""}`);
  });
  window.addEventListener("unhandledrejection", e => {
    const m = e.reason instanceof Error ? e.reason.message : String(e.reason ?? "");
    if (!m || /AbortError|aborted/i.test(m)) return;
    reportProblem("error", m, e.reason instanceof Error ? e.reason.stack : undefined);
  });
  // Saves: a write to the app's server that failed on the server (5xx) or never arrived.
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const isWrite = method !== "GET" && method !== "HEAD" && /\/api\//.test(url) && !/\/api\/(problems|live-match|analytics)/.test(url);
    try {
      const res = await realFetch(input, init);
      if (isWrite && res.status >= 500) reportProblem("save_failed", `${method} ${new URL(url, location.href).pathname.replace(/\/\d+(?=\/|$)/g, "/:id")} → ${res.status}`);
      return res;
    } catch (err) {
      if (isWrite && !(err instanceof DOMException && err.name === "AbortError"))
        reportProblem("save_failed", `${method} ${new URL(url, location.href).pathname.replace(/\/\d+(?=\/|$)/g, "/:id")} didn't reach the server`, String(err));
      throw err;
    }
  };
  window.addEventListener("online", () => void flush());
  setTimeout(() => void flush(), 8000);
}
