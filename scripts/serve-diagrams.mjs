import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const diagramsDir = join(root, "docs", "diagrams");
const manifestPath = join(diagramsDir, "archify", "manifest.json");
const port = Number(process.env.DIAGRAMS_PORT ?? 3004);
const host = process.env.DIAGRAMS_HOST ?? "127.0.0.1";

const contentTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
  [".txt", "text/plain; charset=utf-8"],
  [".md", "text/markdown; charset=utf-8"],
  [".mmd", "text/plain; charset=utf-8"],
]);

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function readManifest() {
  if (!existsSync(manifestPath)) return { diagrams: [] };
  return JSON.parse(readFileSync(manifestPath, "utf8"));
}

function outputUrl(entry) {
  const absolute = resolve(root, entry.output);
  return relative(diagramsDir, absolute).split(sep).join("/");
}

function sourceUrl(entry) {
  const absolute = resolve(root, entry.source);
  return relative(diagramsDir, absolute).split(sep).join("/");
}

function renderIndex() {
  const manifest = readManifest();
  const rows = manifest.diagrams
    .map((entry) => {
      const output = escapeHtml(outputUrl(entry));
      const source = escapeHtml(sourceUrl(entry));
      return `<tr>
        <td><a href="/${output}">${escapeHtml(entry.slug)}</a></td>
        <td>${escapeHtml(entry.type)}</td>
        <td>${escapeHtml(entry.use ?? "")}</td>
        <td><span class="status">${escapeHtml(entry.status ?? "")}</span></td>
        <td><a href="/${source}">source</a></td>
      </tr>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>dvibd diagrams</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f2f3f8;
    --ink: #16181f;
    --soft: #5c6170;
    --line: rgba(22, 24, 31, 0.12);
    --accent: #5a48ee;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0c0d14;
      --ink: #eef0f7;
      --soft: #9aa1b8;
      --line: rgba(238, 240, 247, 0.12);
      --accent: #a098ff;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100dvh;
    background: var(--bg);
    color: var(--ink);
    font-family: "Rethink Sans Variable", system-ui, "Segoe UI", Roboto, sans-serif;
    line-height: 1.5;
  }
  main {
    width: min(100% - 2rem, 72rem);
    margin-inline: auto;
    padding: 3rem 0;
  }
  h1 { margin: 0 0 0.5rem; font-size: 1.75rem; }
  p.lead { margin: 0 0 2rem; color: var(--soft); }
  table { width: 100%; border-collapse: collapse; }
  th, td {
    padding: 0.75rem 0.5rem;
    border-bottom: 1px solid var(--line);
    text-align: left;
    vertical-align: top;
  }
  th { color: var(--soft); font-size: 0.875rem; font-weight: 600; }
  a { color: var(--accent); }
  .status { color: var(--soft); font-size: 0.875rem; }
  .empty { color: var(--soft); padding: 2rem 0; }
</style>
</head>
<body>
<main>
  <h1>dvibd diagrams</h1>
  <p class="lead">Archify diagrams under <code>archify/</code>. <a href="/mermaid/index.html">Open the Mermaid diagram gallery</a>.</p>
  ${manifest.diagrams.length === 0 ? '<p class="empty">No diagrams in the manifest.</p>' : `<table>
    <thead>
      <tr><th>Diagram</th><th>Type</th><th>Use</th><th>Status</th><th>Source</th></tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>`}
</main>
</body>
</html>`;
}

function send(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

const server = createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    send(res, 405, "Method not allowed\n");
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? "/", `http://${host}:${port}`).pathname);
  } catch {
    send(res, 400, "Bad request\n");
    return;
  }

  if (pathname === "/" || pathname === "/index.html") {
    const html = renderIndex();
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(req.method === "HEAD" ? undefined : html);
    return;
  }

  const target = resolve(diagramsDir, `.${pathname}`);
  if (target !== diagramsDir && !target.startsWith(`${diagramsDir}${sep}`)) {
    send(res, 403, "Forbidden\n");
    return;
  }
  let fileTarget = target;
  if (existsSync(fileTarget) && statSync(fileTarget).isDirectory()) {
    fileTarget = join(fileTarget, "index.html");
  }
  if (!existsSync(fileTarget) || !statSync(fileTarget).isFile()) {
    send(res, 404, "Not found\n");
    return;
  }

  const type = contentTypes.get(extname(fileTarget).toLowerCase()) ?? "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": statSync(fileTarget).size,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(fileTarget).pipe(res);
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. Set DIAGRAMS_PORT to another port.`);
  } else {
    console.error(error);
  }
  process.exit(1);
});

server.listen(port, host, () => {
  console.log(`Diagrams: http://${host}:${port}/`);
  console.log(`Serving ${diagramsDir}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
