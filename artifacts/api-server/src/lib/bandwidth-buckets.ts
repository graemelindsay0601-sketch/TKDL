// Groups request paths for the bandwidth meter: ids collapsed, static files by folder. Pure.
export function routeBucket(url: string, method = "GET"): string {
  const path = url.split("?")[0] || "/";
  const m = method === "GET" || method === "HEAD" ? "" : `${method} `;
  if (path.startsWith("/assets/")) return /\.(js|css)$/.test(path) ? `[app code] /assets/*.${path.endsWith(".css") ? "css" : "js"}` : "[images] /assets";
  if (/\.(png|jpe?g|webp|gif|svg|ico|avif)$/i.test(path)) return `[images] /${path.split("/")[1] || ""}`;
  if (/\.(mp3|wav|ogg|m4a|mp4|webm)$/i.test(path)) return `[media] /${path.split("/")[1] || ""}`;
  if (!path.startsWith("/api/")) return /\.\w+$/.test(path) ? `[files] ${path.split("/").slice(0, 2).join("/")}` : "[pages] index.html";
  const clean = path
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, "/:id")
    .replace(/\/\d+(?=\/|$)/g, "/:id")
    .replace(/\/(league|career|shadow|tour)-:id/g, "/$1-:id");
  return m + clean;
}
