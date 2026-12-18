// In-memory local permalink store for redacted receipts. Phase 1 keeps this on the
// local development server; public hosting is deliberately out of scope.
import { randomBytes } from "node:crypto";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function secretHits(value, hits = []) {
  if (typeof value === "string") {
    const patterns = [
      [/\bsk-[A-Za-z0-9_-]{8,}\b/, "OpenAI-style key"],
      [/\botk_[A-Za-z0-9_-]{8,}\b/, "Otari-style key"],
      [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key block"],
      [/(password|passwd|secret|token|api[_-]?key)\s*[:=]\s*(?!\[redacted\])[^\s,;]{4,}/i, "secret-like assignment"],
    ];
    for (const [pattern, label] of patterns) if (pattern.test(value) && !hits.includes(label)) hits.push(label);
    return hits;
  }
  if (Array.isArray(value)) value.forEach((item) => secretHits(item, hits));
  else if (value && typeof value === "object") Object.values(value).forEach((item) => secretHits(item, hits));
  return hits;
}

function redact(value) {
  if (typeof value === "string") {
    return value
      .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, "[redacted-key]")
      .replace(/\botk_[A-Za-z0-9_-]{8,}\b/g, "[redacted-key]")
      .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[redacted-private-key]")
      .replace(/(password|passwd|secret|token|api[_-]?key)(\s*[:=]\s*)[^\s,;]{4,}/gi, "$1$2[redacted]");
  }
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redact(item)]));
  return value;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
  })[char]);
}

export class ReceiptStore {
  constructor(options = {}) {
    this.receipts = new Map();
    this.randomBytes = options.randomBytes || randomBytes;
    this.baseUrl = options.baseUrl || "http://127.0.0.1:8080";
  }

  publish(input) {
    const receipt = input && typeof input === "object" && !Array.isArray(input) ? input.receipt : null;
    if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
      return { ok: false, reason: "Body must be JSON with a receipt object." };
    }
    if (!/^RCP-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(String(receipt.id || ""))) {
      return { ok: false, reason: "The receipt id is missing or not a Hire-an-Agent receipt id." };
    }
    if (receipt.publication !== undefined) {
      return { ok: false, reason: "Send the receipt without its publication field; the server assigns publication metadata." };
    }
    const redacted = redact(clone(receipt));
    const hits = secretHits(redacted);
    if (hits.length) {
      return { ok: false, reason: `The redacted receipt still contains secret-shaped text (${hits.join(", ")}).` };
    }
    const key = this.randomBytes(18).toString("base64url");
    const permalink = `${this.baseUrl.replace(/\/$/, "")}/r/${encodeURIComponent(redacted.id)}?key=${encodeURIComponent(key)}`;
    this.receipts.set(redacted.id, {
      key,
      receipt: redacted,
      publishedAt: new Date().toISOString(),
    });
    return { ok: true, permalink };
  }

  read(id, key) {
    const entry = this.receipts.get(id);
    if (!entry || entry.key !== key) return null;
    return entry;
  }

  page(id, key) {
    const entry = this.read(id, key);
    if (!entry) return null;
    const receipt = entry.receipt;
    const rows = [
      ["Receipt", receipt.id],
      ["Job", `${receipt.title || "Untitled"} (${receipt.jobId || "unknown"})`],
      ["Specialist", receipt.agentName || receipt.agentId || "unknown"],
      ["Card", receipt.cardType || "unknown"],
      ["Created", receipt.createdAt || "unknown"],
      ["Published", entry.publishedAt],
      ["Scope", receipt.scope ? `${receipt.scope.pilotHours || "?"} pilot hours · no payment · not a binding contract` : "MVP pilot"],
    ];
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hire-an-Agent receipt ${escapeHtml(receipt.id)}</title><style>body{font-family:system-ui;margin:2rem auto;max-width:760px;line-height:1.5;color:#1f2933}main{border:1px solid #ddd;border-radius:1rem;padding:1.5rem}dt{font-weight:800}dd{margin:0 0 .8rem}code{background:#f3f3f3;padding:.1rem .3rem;border-radius:.3rem}</style></head><body><main><h1>Hire-an-Agent engagement receipt</h1><p>This is a redacted opt-in public copy of a browser-local MVP receipt. It is not payment, payroll or a legally binding contract.</p><dl>${rows.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join("")}</dl><h2>Redacted JSON</h2><pre><code>${escapeHtml(JSON.stringify(receipt, null, 2))}</code></pre></main></body></html>`;
  }
}

export const __test__ = { redact, secretHits };
