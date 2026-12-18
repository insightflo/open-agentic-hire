// Page-owned state and operations for Hire-an-Agent. This module is deliberately usable
// in Node tests as well as in the browser: all DOM work lives in js/ui.js.
import { WORK_CARDS, SPECIALISTS, PAGE_FACTS } from "./data.js";

const STORE_KEY = "hire-an-agent-state-v1";
const MAX_TEXT = 12000;
const MAX_LISTING = 400;

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) { this.map.set(key, String(value)); }
  removeItem(key) { this.map.delete(key); }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function nowIso(clock = () => new Date()) {
  return clock().toISOString();
}

function cleanText(value, max = MAX_TEXT) {
  return String(value ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
}

function makeId(prefix, random = Math.random) {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let body = "";
  for (let index = 0; index < 6; index += 1) {
    body += alphabet[Math.floor(random() * alphabet.length)];
  }
  return `${prefix}-${body}`;
}

function firstSentence(text) {
  const cleaned = cleanText(text, 500).replace(/\s+/g, " ");
  if (!cleaned) return "No objective supplied.";
  const match = cleaned.match(/^(.{20,220}?[.!?])(?:\s|$)/);
  return match ? match[1] : `${cleaned.slice(0, 220)}${cleaned.length > 220 ? "…" : ""}`;
}

function splitMeaningfulLines(text) {
  return cleanText(text)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, MAX_LISTING);
}

function baseName(path) {
  return String(path).split(/[\\/]/).filter(Boolean).pop() || String(path);
}

function classifyFileName(path) {
  const lower = baseName(path).toLowerCase();
  if (lower === ".env" || lower.endsWith(".env") || lower.includes(".env.")
    || /(^|[._-])(id_rsa|credentials|secrets?|token|apikey|api-key|password|private-key)([._-]|$)/.test(lower)
    || lower.endsWith(".pem") || lower.endsWith(".key") || lower.includes("secret") || lower.includes("password")) {
    return "sensitive";
  }
  if (/\.(png|jpe?g|gif|webp|mp4|mov|mp3|wav)$/.test(lower)) return "media";
  if (/\.(pdf|docx?|xlsx?|pptx?|md|txt|csv)$/.test(lower)) return "documents";
  if (/\.(js|mjs|ts|tsx|py|rb|go|rs|java|css|html|json|ya?ml)$/.test(lower)) return "code-or-config";
  if (/\.(zip|tar|gz|dmg|pkg|exe)$/.test(lower)) return "archives-or-installers";
  if (lower.startsWith(".") || lower.includes("tmp") || lower.includes("cache")) return "review";
  return "review";
}

function publicClone(value) {
  return clone(value);
}

function findSecretPatterns(value, path = "", hits = []) {
  if (typeof value === "string") {
    const patterns = [
      [/\bsk-[A-Za-z0-9_-]{8,}\b/, "OpenAI-style key"],
      [/\botk_[A-Za-z0-9_-]{8,}\b/, "Otari-style key"],
      [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key block"],
      [/(password|passwd|secret|token|api[_-]?key)\s*[:=]\s*(?!\[redacted\])[^\s,;]{4,}/i, "secret-like assignment"],
    ];
    for (const [pattern, label] of patterns) {
      if (pattern.test(value) && !hits.includes(label)) hits.push(label);
    }
    return hits;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => findSecretPatterns(item, `${path}[${index}]`, hits));
    return hits;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) findSecretPatterns(item, path ? `${path}.${key}` : key, hits);
  }
  return hits;
}

function redactSecrets(value) {
  if (typeof value === "string") {
    return value
      .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, "[redacted-key]")
      .replace(/\botk_[A-Za-z0-9_-]{8,}\b/g, "[redacted-key]")
      .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[redacted-private-key]")
      .replace(/(password|passwd|secret|token|api[_-]?key)(\s*[:=]\s*)[^\s,;]{4,}/gi, "$1$2[redacted]");
  }
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactSecrets(item)]));
  }
  return value;
}

export class HirePage {
  constructor(options = {}) {
    this.storage = options.storage || (typeof globalThis.localStorage !== "undefined" ? globalThis.localStorage : new MemoryStorage());
    this.clock = options.clock || (() => new Date());
    this.random = options.random || Math.random;
    this.fetchImpl = options.fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
    this.urlAuditEndpoint = options.urlAuditEndpoint || "/api/url-audit";
    this.publishEndpoint = options.publishEndpoint || "/api/receipts/publish";
    this.load();
  }

  load() {
    const empty = { version: 0, jobs: [], receipts: [], counters: {} };
    try {
      const raw = this.storage.getItem(STORE_KEY);
      this.state = raw ? { ...empty, ...JSON.parse(raw) } : empty;
    } catch {
      this.state = empty;
    }
  }

  save() {
    this.storage.setItem(STORE_KEY, JSON.stringify(this.state));
  }

  mutate(fn) {
    const result = fn();
    this.state.version += 1;
    this.save();
    return result;
  }

  card(cardType) {
    return WORK_CARDS.find((item) => item.id === cardType) || null;
  }

  agent(agentId) {
    return SPECIALISTS.find((item) => item.id === agentId) || null;
  }

  job(jobId) {
    return this.state.jobs.find((item) => item.id === jobId) || null;
  }

  receipt(receiptId) {
    return this.state.receipts.find((item) => item.id === receiptId) || null;
  }

  getState() {
    return publicClone({
      facts: PAGE_FACTS,
      workCards: WORK_CARDS,
      specialists: SPECIALISTS,
      version: this.state.version,
      jobs: this.state.jobs,
      receipts: this.state.receipts,
    });
  }

  createJobDraft(args = {}) {
    const cardType = cleanText(args.cardType, 80);
    const title = cleanText(args.title, 120);
    const input = cleanText(args.input);
    const notes = cleanText(args.notes, 1000);
    const card = this.card(cardType);
    if (!card) return { ok: false, field: "cardType", reason: `Unknown work card "${cardType}". Choose one of: ${WORK_CARDS.map((item) => item.id).join(", ")}.` };
    if (!title) return { ok: false, field: "title", reason: "Give the job a short title." };
    if (!input) return { ok: false, field: "input", reason: `Add ${card.inputLabel.toLowerCase()} for the ${card.title} card.` };
    if (cardType === "url-healthcheck" && !/^https?:\/\//i.test(input)) {
      return { ok: false, field: "input", reason: "The URL healthcheck needs one public http or https URL." };
    }
    if (cardType === "file-triage" && splitMeaningfulLines(input).length > MAX_LISTING) {
      return { ok: false, field: "input", reason: `Keep the file listing to ${MAX_LISTING} lines or fewer.` };
    }
    return this.mutate(() => {
      const job = {
        id: makeId("JOB", this.random),
        cardType,
        title,
        input,
        notes,
        status: "draft",
        artifact: null,
        shortlist: [],
        createdAt: nowIso(this.clock),
        updatedAt: nowIso(this.clock),
      };
      this.state.jobs.unshift(job);
      this.state.jobs = this.state.jobs.slice(0, 50);
      return { ok: true, job: clone(job), version: this.state.version + 1 };
    });
  }

  updateJob(job, patch) {
    Object.assign(job, patch, { updatedAt: nowIso(this.clock) });
    return clone(job);
  }

  async runWorkCard(args = {}) {
    const job = this.job(cleanText(args.jobId, 30));
    if (!job) return { ok: false, field: "jobId", reason: "No job draft has that id. Read the catalog and create or choose a job first." };
    if (job.cardType === "url-healthcheck") {
      return this.runUrlHealthcheck(job);
    }
    const artifact = job.cardType === "doc-brief" ? this.buildBriefArtifact(job) : this.buildTriageArtifact(job);
    return this.mutate(() => {
      const fresh = this.job(job.id);
      const updated = this.updateJob(fresh, { artifact, status: "completed" });
      return { ok: true, job: updated, artifact, version: this.state.version + 1 };
    });
  }

  buildBriefArtifact(job) {
    const lines = splitMeaningfulLines(job.input);
    const constraints = lines.filter((line) => /must|can't|cannot|deadline|budget|only|never|no /i.test(line)).slice(0, 6);
    const acceptance = lines.filter((line) => /done|accept|success|pass|measure|metric|verify|test/i.test(line)).slice(0, 6);
    return {
      kind: "document-brief",
      objective: firstSentence(job.input),
      scope: lines.slice(0, 8),
      constraints: constraints.length ? constraints : ["No explicit constraint found in the notes."],
      acceptanceChecks: acceptance.length ? acceptance : ["Define one observable completion check before handoff."],
      openQuestions: ["Who owns the final approval?", "What is the deadline?", "Which systems may the agent access?"],
      sourceCharacters: job.input.length,
      generatedAt: nowIso(this.clock),
    };
  }

  buildTriageArtifact(job) {
    const lines = splitMeaningfulLines(job.input);
    const groups = { sensitive: [], documents: [], "code-or-config": [], media: [], "archives-or-installers": [], review: [] };
    for (const line of lines) groups[classifyFileName(line)].push(line);
    const counts = Object.fromEntries(Object.entries(groups).map(([key, value]) => [key, value.length]));
    return {
      kind: "file-triage",
      counts,
      groups,
      advice: groups.sensitive.length
        ? "Treat sensitive-looking names as review-only. Do not move, upload or delete them through this MVP."
        : "No secret-shaped file names were found in the pasted listing. This is not a guarantee.",
      sourceLines: lines.length,
      generatedAt: nowIso(this.clock),
    };
  }

  async runUrlHealthcheck(job) {
    const targetUrl = cleanText(job.input, 2048);
    if (!this.fetchImpl) {
      return { ok: false, reason: "No fetch implementation is available for the URL audit API." };
    }
    let response;
    let payload;
    try {
      response = await this.fetchImpl(this.urlAuditEndpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: targetUrl }),
      });
      payload = await response.json();
    } catch (error) {
      return { ok: false, reason: `The local URL audit API did not answer. Start it with npm run serve. (${error.message})` };
    }
    if (!response.ok || !payload || payload.ok !== true) {
      return { ok: false, reason: payload?.reason || `The URL audit API refused the check with HTTP ${response.status}.` };
    }
    const artifact = {
      kind: "url-healthcheck",
      targetUrl,
      audit: payload.audit,
      generatedAt: nowIso(this.clock),
    };
    return this.mutate(() => {
      const fresh = this.job(job.id);
      const updated = this.updateJob(fresh, { artifact, status: "completed" });
      return { ok: true, job: updated, artifact, version: this.state.version + 1 };
    });
  }

  shortlistAgent(args = {}) {
    const job = this.job(cleanText(args.jobId, 30));
    const agent = this.agent(cleanText(args.agentId, 80));
    if (!job) return { ok: false, field: "jobId", reason: "No job draft has that id." };
    if (!agent) return { ok: false, field: "agentId", reason: "No specialist has that id. Read the catalog for the current roster." };
    if (!agent.cardTypes.includes(job.cardType)) {
      return { ok: false, field: "agentId", reason: `${agent.name} does not cover ${job.cardType}. Choose a specialist whose cardTypes include it.` };
    }
    if (job.status !== "completed") {
      return { ok: false, field: "jobId", reason: "Run the work card before shortlisting, so the engagement has an artifact to reference." };
    }
    return this.mutate(() => {
      const fresh = this.job(job.id);
      if (!fresh.shortlist.includes(agent.id)) fresh.shortlist.push(agent.id);
      const updated = this.updateJob(fresh, {});
      return { ok: true, job: updated, agent: clone(agent), version: this.state.version + 1 };
    });
  }

  confirmEngagement(args = {}) {
    const job = this.job(cleanText(args.jobId, 30));
    const agent = this.agent(cleanText(args.agentId, 80));
    const expectedVersion = Number(args.expectedVersion);
    const requesterLabel = cleanText(args.requesterLabel, 120) || "Local visitor";
    if (!job) return { ok: false, field: "jobId", reason: "No job draft has that id." };
    if (!agent) return { ok: false, field: "agentId", reason: "No specialist has that id." };
    if (!job.shortlist.includes(agent.id)) return { ok: false, field: "agentId", reason: `${agent.name} is not shortlisted for ${job.id}. Shortlist the specialist first.` };
    if (!Number.isInteger(expectedVersion) || expectedVersion !== this.state.version) {
      return { ok: false, field: "expectedVersion", reason: `The page state changed. Read the catalog again and use the current version ${this.state.version}.` };
    }
    if (!job.artifact) return { ok: false, field: "jobId", reason: "The job has no completed artifact. Run the work card first." };
    return this.mutate(() => {
      const fresh = this.job(job.id);
      const receipt = {
        id: makeId("RCP", this.random),
        jobId: fresh.id,
        title: fresh.title,
        cardType: fresh.cardType,
        agentId: agent.id,
        agentName: agent.name,
        requesterLabel,
        scope: {
          summary: this.card(fresh.cardType).summary,
          pilotHours: this.card(fresh.cardType).pilotHours,
          noPayment: true,
          bindingContract: false,
        },
        artifactSummary: this.summarizeArtifact(fresh.artifact),
        createdAt: nowIso(this.clock),
        stateVersionAtConfirmation: this.state.version + 1,
        storage: "local-first",
        publication: { status: "local-only", permalink: null, publishedAt: null, secretScan: "not-run" },
      };
      this.state.receipts.unshift(receipt);
      this.state.receipts = this.state.receipts.slice(0, 100);
      this.updateJob(fresh, { status: "engaged" });
      return { ok: true, receipt: clone(receipt), job: clone(fresh), version: this.state.version + 1 };
    });
  }

  summarizeArtifact(artifact) {
    if (!artifact) return null;
    if (artifact.kind === "document-brief") {
      return { kind: artifact.kind, objective: artifact.objective, acceptanceChecks: artifact.acceptanceChecks };
    }
    if (artifact.kind === "file-triage") {
      return { kind: artifact.kind, counts: artifact.counts, advice: artifact.advice, sourceLines: artifact.sourceLines };
    }
    if (artifact.kind === "url-healthcheck") {
      return { kind: artifact.kind, targetUrl: artifact.targetUrl, audit: artifact.audit };
    }
    return { kind: artifact.kind || "unknown" };
  }

  getReceipt(args = {}) {
    const receipt = this.receipt(cleanText(args.receiptId, 30));
    if (!receipt) return { ok: false, field: "receiptId", reason: "No local receipt has that id." };
    return { ok: true, receipt: clone(receipt) };
  }

  async publishReceipt(args = {}) {
    const receipt = this.receipt(cleanText(args.receiptId, 30));
    if (!receipt) return { ok: false, field: "receiptId", reason: "No local receipt has that id." };
    if (args.acknowledgedSecretRisk !== true) {
      return { ok: false, field: "acknowledgedSecretRisk", reason: "Publishing is opt-in. Confirm that you reviewed the secret-pattern warning first." };
    }
    const publicPayload = redactSecrets({ ...clone(receipt), publication: undefined });
    const hits = findSecretPatterns(receipt);
    if (hits.length && args.overrideSecretWarning !== true) {
      return {
        ok: false,
        field: "overrideSecretWarning",
        requiresExplicitOverride: true,
        secretPatternTypes: hits,
        reason: `This receipt contains secret-shaped text (${hits.join(", ")}). Nothing was published. If this is a false positive, publish again with overrideSecretWarning true after checking it yourself.`,
      };
    }
    if (!this.fetchImpl) return { ok: false, reason: "No fetch implementation is available for the receipt permalink API." };
    let response;
    let payload;
    try {
      response = await this.fetchImpl(this.publishEndpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ receipt: publicPayload }),
      });
      payload = await response.json();
    } catch (error) {
      return { ok: false, reason: `The local receipt permalink API did not answer. Start it with npm run serve. (${error.message})` };
    }
    if (!response.ok || !payload || payload.ok !== true || typeof payload.permalink !== "string") {
      return { ok: false, reason: payload?.reason || `The receipt permalink API refused publishing with HTTP ${response.status}.` };
    }
    return this.mutate(() => {
      const fresh = this.receipt(receipt.id);
      fresh.publication = {
        status: "published",
        permalink: payload.permalink,
        publishedAt: nowIso(this.clock),
        secretScan: hits.length ? "override-after-warning" : "clean",
      };
      this.save();
      return { ok: true, receipt: clone(fresh), permalink: payload.permalink, redacted: true, version: this.state.version + 1 };
    });
  }
}

export const App = {
  page: null,
};

export function createPage(options = {}) {
  App.page = new HirePage(options);
  return App.page;
}

if (typeof globalThis.document !== "undefined" && !App.page) {
  createPage();
}

export const __test__ = {
  MemoryStorage,
  classifyFileName,
  findSecretPatterns,
  redactSecrets,
  splitMeaningfulLines,
};
