// Local development server for the static agentic site plus the two minimal APIs the
// MVP needs: read-only URL audit and opt-in redacted receipt permalinks.
import http from "node:http";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditUrl } from "./ssrf.mjs";
import { ReceiptStore } from "./receipts.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".woff2": "font/woff2",
};

const PUBLIC_PATHS = new Set([
  "/agent-manifest.json",
  "/links.json",
  "/agent-mcp.json",
  "/hire_an_agent.network.json",
  "/.well-known/nsdeploy.json",
  "/.well-known/nsdeploy-agent.json",
]);

function send(response, status, body, headers = {}) {
  response.writeHead(status, {
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers,
  });
  response.end(body);
}

function sendJson(response, status, payload, extra = {}) {
  send(response, status, JSON.stringify(payload), { "content-type": "application/json; charset=utf-8", ...extra });
}

async function readBody(request, limit = 64 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error("Request body is too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readJson(request) {
  const text = await readBody(request);
  try {
    return { ok: true, value: JSON.parse(text || "{}") };
  } catch {
    return { ok: false, reason: "Body must be valid JSON." };
  }
}

function safeJoin(root, pathname) {
  const decoded = decodeURIComponent(pathname);
  const candidate = path.resolve(root, `.${decoded}`);
  if (!candidate.startsWith(`${root}${path.sep}`) && candidate !== root) return null;
  return candidate;
}

function corsFor(pathname) {
  return PUBLIC_PATHS.has(pathname) || pathname.startsWith("/bridge/") ? { "access-control-allow-origin": "*" } : {};
}

async function serveStatic(request, response, pathname, root) {
  const joined = safeJoin(root, pathname);
  if (!joined) {
    sendJson(response, 403, { ok: false, reason: "Path is outside the site folder." });
    return;
  }
  let filePath = joined;
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = path.join(filePath, "index.html");
    const resolved = await realpath(filePath);
    if (!resolved.startsWith(`${root}${path.sep}`) && resolved !== root) {
      sendJson(response, 403, { ok: false, reason: "Path is outside the site folder." });
      return;
    }
    const body = await readFile(resolved);
    const type = TYPES[path.extname(resolved).toLowerCase()] || "application/octet-stream";
    const headers = {
      "content-type": type,
      ...corsFor(pathname),
    };
    if (resolved.endsWith(path.join("runtime", "sandbox-worker.js"))) {
      headers["content-security-policy"] = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
    }
    send(response, 200, body, headers);
  } catch {
    sendJson(response, 404, { ok: false, reason: "Not found." }, corsFor(pathname));
  }
}

export function createDevServer(options = {}) {
  const root = path.resolve(options.root || ROOT);
  const store = options.receiptStore || new ReceiptStore({ baseUrl: options.publicBaseUrl || "http://127.0.0.1:8080" });
  const audit = options.auditImpl || auditUrl;
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url || "/", "http://localhost");
    const pathname = url.pathname;
    try {
      if (pathname === "/api/url-audit") {
        if (request.method !== "POST") {
          sendJson(response, 405, { ok: false, reason: "Use POST with JSON {\"url\":\"https://…\"}." });
          return;
        }
        const body = await readJson(request);
        if (!body.ok) {
          sendJson(response, 400, { ok: false, reason: body.reason });
          return;
        }
        const result = await audit(body.value.url);
        sendJson(response, result.ok ? 200 : 400, result);
        return;
      }
      if (pathname === "/api/receipts/publish") {
        if (request.method !== "POST") {
          sendJson(response, 405, { ok: false, reason: "Use POST with JSON {\"receipt\":{…}}." });
          return;
        }
        const body = await readJson(request);
        if (!body.ok) {
          sendJson(response, 400, { ok: false, reason: body.reason });
          return;
        }
        const result = store.publish(body.value);
        sendJson(response, result.ok ? 200 : 400, result);
        return;
      }
      if (pathname.startsWith("/r/")) {
        const id = decodeURIComponent(pathname.slice(3));
        const page = store.page(id, url.searchParams.get("key") || "");
        if (!page) {
          send(response, 404, "Receipt not found.", { "content-type": "text/plain; charset=utf-8" });
          return;
        }
        send(response, 200, page, { "content-type": "text/html; charset=utf-8" });
        return;
      }
      if (!["GET", "HEAD"].includes(request.method)) {
        sendJson(response, 405, { ok: false, reason: "Only GET and HEAD are available for static files." });
        return;
      }
      await serveStatic(request, response, pathname, root);
    } catch (error) {
      sendJson(response, 500, { ok: false, reason: "The local server failed without completing the request." });
      console.error(error);
    }
  });
  if (!options.receiptStore && !options.publicBaseUrl) {
    server.once("listening", () => {
      const address = server.address();
      if (!address || typeof address !== "object") return;
      const host = address.address === "0.0.0.0" || address.address === "::" ? "127.0.0.1" : address.address;
      const printableHost = host.includes(":") ? `[${host}]` : host;
      store.baseUrl = `http://${printableHost}:${address.port}`;
    });
  }
  return server;
}

function parseArgs(argv) {
  const options = { host: "127.0.0.1", port: 8080 };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--host") options.host = argv[++index];
    else if (argv[index] === "--port") options.port = Number(argv[++index]);
    else throw new Error(`Unexpected argument: ${argv[index]}`);
  }
  return options;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  const server = createDevServer();
  server.listen(options.port, options.host, () => {
    const address = server.address();
    console.log(`Hire-an-Agent local MVP listening on http://${options.host}:${address.port}`);
  });
}
