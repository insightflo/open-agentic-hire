import assert from "node:assert/strict";
import test from "node:test";
import { createPage, __test__ } from "../js/app.js";
import { registerActions } from "../site-actions.js";
import { ActionRegistry } from "../runtime/actions.js";

function memoryPage(extra = {}) {
  return createPage({
    storage: new __test__.MemoryStorage(),
    clock: () => new Date("2026-12-16T12:00:00Z"),
    ...extra,
  });
}

function response(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

test("document brief flow creates a draft, completes it, shortlists and confirms a local receipt", async () => {
  const page = memoryPage();
  const draft = page.createJobDraft({
    cardType: "doc-brief",
    title: "Launch brief",
    input: "We need a launch brief. It must be ready by Friday. Success means the CEO can approve it.",
  });
  assert.equal(draft.ok, true, draft.reason);
  assert.equal(page.state.version, 1);

  const run = await page.runWorkCard({ jobId: draft.job.id });
  assert.equal(run.ok, true, run.reason);
  assert.equal(run.artifact.kind, "document-brief");
  assert.equal(run.job.status, "completed");

  const wrong = page.shortlistAgent({ jobId: draft.job.id, agentId: "uptime-scout" });
  assert.equal(wrong.ok, false);
  assert.match(wrong.reason, /does not cover/);

  const shortlist = page.shortlistAgent({ jobId: draft.job.id, agentId: "brief-builder" });
  assert.equal(shortlist.ok, true, shortlist.reason);

  const stale = page.confirmEngagement({ jobId: draft.job.id, agentId: "brief-builder", expectedVersion: 1 });
  assert.equal(stale.ok, false);
  assert.match(stale.reason, /current version/);

  const confirm = page.confirmEngagement({ jobId: draft.job.id, agentId: "brief-builder", expectedVersion: page.state.version });
  assert.equal(confirm.ok, true, confirm.reason);
  assert.match(confirm.receipt.id, /^RCP-/);
  assert.equal(confirm.receipt.publication.status, "local-only");
  assert.equal(confirm.receipt.scope.noPayment, true);
  assert.equal(confirm.receipt.scope.bindingContract, false);
});

test("file triage classifies secret-shaped names without deleting or moving anything", async () => {
  const page = memoryPage();
  const draft = page.createJobDraft({
    cardType: "file-triage",
    title: "Export cleanup",
    input: "notes.md\n.env\nreport.pdf\narchive.zip\nsrc/index.js",
  });
  assert.equal(draft.ok, true, draft.reason);
  const run = await page.runWorkCard({ jobId: draft.job.id });
  assert.equal(run.ok, true, run.reason);
  assert.equal(run.artifact.counts.sensitive, 1);
  assert.deepEqual(run.artifact.groups.sensitive, [".env"]);
  assert.match(run.artifact.advice, /Do not move, upload or delete/);
});

test("URL healthcheck uses the audit API and stores a successful artifact", async () => {
  const calls = [];
  const page = memoryPage({
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return response({ ok: true, audit: { statusCode: 200, finalUrl: "https://example.com/", elapsedMs: 42 } });
    },
  });
  const draft = page.createJobDraft({ cardType: "url-healthcheck", title: "Status page", input: "https://example.com/" });
  const run = await page.runWorkCard({ jobId: draft.job.id });
  assert.equal(run.ok, true, run.reason);
  assert.equal(run.artifact.audit.statusCode, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/url-audit");
  assert.equal(JSON.parse(calls[0].options.body).url, "https://example.com/");
});

test("receipt publishing is opt-in, warns on secret-shaped content and publishes redacted copies", async () => {
  const posted = [];
  const page = memoryPage({
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      posted.push(body);
      return response({ ok: true, permalink: "http://127.0.0.1:8080/r/RCP-ABCDEF?key=test" });
    },
  });
  const draft = page.createJobDraft({
    cardType: "doc-brief",
    title: "Secret check",
    input: "token=abcdef123456 is in the rough notes. We need a brief.",
  });
  await page.runWorkCard({ jobId: draft.job.id });
  page.shortlistAgent({ jobId: draft.job.id, agentId: "brief-builder" });
  const confirm = page.confirmEngagement({ jobId: draft.job.id, agentId: "brief-builder", expectedVersion: page.state.version });
  assert.equal(confirm.ok, true, confirm.reason);

  const noAck = await page.publishReceipt({ receiptId: confirm.receipt.id });
  assert.equal(noAck.ok, false);
  assert.match(noAck.reason, /opt-in/);

  const warned = await page.publishReceipt({ receiptId: confirm.receipt.id, acknowledgedSecretRisk: true });
  assert.equal(warned.ok, false);
  assert.equal(warned.requiresExplicitOverride, true);
  assert.equal(posted.length, 0);

  const published = await page.publishReceipt({ receiptId: confirm.receipt.id, acknowledgedSecretRisk: true, overrideSecretWarning: true });
  assert.equal(published.ok, true, published.reason);
  assert.equal(published.receipt.publication.status, "published");
  assert.equal(posted.length, 1);
  assert.equal(JSON.stringify(posted[0]).includes("abcdef123456"), false);
});

function registryFor(page) {
  const registry = new ActionRegistry();
  const scope = { base: "http://localhost:8080/", network: "hire_an_agent" };
  registerActions({ register: (definition) => registry.register(scope, definition) });
  return registry;
}

async function runAction(registry, name, args, confirm = async () => true) {
  const catalog = registry.catalog({ base: "http://localhost:8080/", network: "hire_an_agent" });
  const entry = catalog.find((item) => item.name === name);
  assert.ok(entry, `${name} is not registered`);
  const plan = registry.prepare({ kind: "action", action: entry.ref, arguments: args });
  return registry.execute(plan, confirm, `test-${name}`);
}

test("runtime action registry registers all manifest tools and executes read/write/irreversible effects", async () => {
  const page = memoryPage();
  const registry = registryFor(page);
  const catalog = registry.catalog({ base: "http://localhost:8080/", network: "hire_an_agent" });
  assert.deepEqual(catalog.map((item) => item.name).sort(), [
    "confirm_engagement",
    "create_job_draft",
    "get_catalog",
    "get_receipt",
    "publish_receipt",
    "run_work_card",
    "shortlist_agent",
  ].sort());
  assert.equal(catalog.find((item) => item.name === "get_catalog").effect, "read");
  assert.equal(catalog.find((item) => item.name === "create_job_draft").effect, "write");
  assert.equal(catalog.find((item) => item.name === "confirm_engagement").effect, "irreversible");

  const create = await runAction(registry, "create_job_draft", {
    cardType: "doc-brief",
    title: "Registry flow",
    input: "Create a concise brief. Done means one owner and one deadline.",
  });
  assert.equal(create[0].status, "succeeded");
  assert.equal(create[0].result.ok, true, create[0].result.reason);
  const jobId = create[0].result.job.id;

  const run = await runAction(registry, "run_work_card", { jobId });
  assert.equal(run[0].result.ok, true, run[0].result.reason);
  const shortlist = await runAction(registry, "shortlist_agent", { jobId, agentId: "brief-builder" });
  assert.equal(shortlist[0].result.ok, true, shortlist[0].result.reason);

  let confirmAsked = false;
  const confirm = await runAction(registry, "confirm_engagement", {
    jobId,
    agentId: "brief-builder",
    expectedVersion: page.state.version,
  }, async (items) => {
    confirmAsked = true;
    assert.equal(items.length, 1);
    assert.equal(items[0].effect, "irreversible");
    return true;
  });
  assert.equal(confirmAsked, true);
  assert.equal(confirm[0].status, "succeeded");
  assert.equal(confirm[0].result.ok, true, confirm[0].result.reason);
});

test("declined irreversible registry action returns no receipt and changes nothing", async () => {
  const page = memoryPage();
  const registry = registryFor(page);
  const draft = page.createJobDraft({ cardType: "doc-brief", title: "Decline test", input: "A brief is needed. Done means approved." });
  await page.runWorkCard({ jobId: draft.job.id });
  page.shortlistAgent({ jobId: draft.job.id, agentId: "brief-builder" });
  const before = page.state.version;
  const result = await runAction(registry, "confirm_engagement", {
    jobId: draft.job.id,
    agentId: "brief-builder",
    expectedVersion: page.state.version,
  }, async () => false);
  assert.equal(result, null);
  assert.equal(page.state.version, before);
  assert.equal(page.state.receipts.length, 0);
});
