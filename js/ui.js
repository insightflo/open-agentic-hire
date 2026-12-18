// Manual page UI. It intentionally uses the same HirePage operations that the assistant
// actions call, so the visitor and agent cannot diverge.
import { App } from "./app.js";
import { WORK_CARDS, SPECIALISTS } from "./data.js";

const $ = (selector, root = document) => root.querySelector(selector);

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
  })[char]);
}

function cardById(id) {
  return WORK_CARDS.find((card) => card.id === id);
}

function agentById(id) {
  return SPECIALISTS.find((agent) => agent.id === id);
}

function statusLine(message, isError = false) {
  const node = $("#status");
  node.textContent = message;
  node.dataset.tone = isError ? "error" : "ok";
}

function renderCards() {
  $("#work-cards").innerHTML = WORK_CARDS.map((card) => `
    <article class="work-card" data-card="${card.id}">
      <div class="card-topline">
        <span class="card-kicker">${escapeHtml(card.shortTitle)}</span>
        <span class="hours">${card.pilotHours}h pilot</span>
      </div>
      <h3>${escapeHtml(card.title)}</h3>
      <p>${escapeHtml(card.summary)}</p>
      <form class="card-form" data-action="create-job" data-card-type="${card.id}">
        <label>Job title
          <input name="title" maxlength="120" required placeholder="${escapeHtml(card.examples[0])}">
        </label>
        <label>${escapeHtml(card.inputLabel)}
          <textarea name="input" rows="5" maxlength="12000" required placeholder="${escapeHtml(card.inputPlaceholder)}"></textarea>
        </label>
        <label>Notes <span class="muted">optional</span>
          <input name="notes" maxlength="1000" placeholder="Constraints, deadline, no-go areas">
        </label>
        <button type="submit">Create local draft</button>
      </form>
    </article>
  `).join("");
}

function artifactSummary(job) {
  const artifact = job.artifact;
  if (!artifact) return "Not run yet.";
  if (artifact.kind === "document-brief") return artifact.objective;
  if (artifact.kind === "file-triage") {
    return `${artifact.sourceLines} lines · sensitive ${artifact.counts.sensitive} · review ${artifact.counts.review}`;
  }
  if (artifact.kind === "url-healthcheck") {
    const audit = artifact.audit || {};
    return `${audit.statusCode || "no status"} · ${audit.finalUrl || artifact.targetUrl} · ${audit.elapsedMs || "?"} ms`;
  }
  return artifact.kind;
}

function renderJobs() {
  const state = App.page.getState();
  const list = $("#jobs-list");
  if (!state.jobs.length) {
    list.innerHTML = `<li class="empty">No local job drafts yet. Create one from a card or ask the assistant.</li>`;
    return;
  }
  list.innerHTML = state.jobs.map((job) => {
    const card = cardById(job.cardType);
    const candidates = SPECIALISTS.filter((agent) => agent.cardTypes.includes(job.cardType));
    const selected = job.shortlist[0] || "";
    return `
      <li class="job" data-job-id="${escapeHtml(job.id)}">
        <div class="job-head">
          <div>
            <strong>${escapeHtml(job.title)}</strong>
            <span class="pill">${escapeHtml(card?.title || job.cardType)}</span>
            <span class="pill ${job.status}">${escapeHtml(job.status)}</span>
          </div>
          <code>${escapeHtml(job.id)}</code>
        </div>
        <p>${escapeHtml(artifactSummary(job))}</p>
        <div class="job-actions">
          <button type="button" data-action="run-job" data-job-id="${escapeHtml(job.id)}">Run work card</button>
          <label class="inline">Specialist
            <select data-action="select-agent" data-job-id="${escapeHtml(job.id)}">
              <option value="">Choose…</option>
              ${candidates.map((agent) => `<option value="${agent.id}" ${selected === agent.id ? "selected" : ""}>${escapeHtml(agent.name)} · ${escapeHtml(agent.role)}</option>`).join("")}
            </select>
          </label>
          <button type="button" data-action="shortlist" data-job-id="${escapeHtml(job.id)}">Shortlist</button>
          <button type="button" class="primary" data-action="confirm" data-job-id="${escapeHtml(job.id)}">Confirm engagement</button>
        </div>
      </li>
    `;
  }).join("");
}

function renderReceipts() {
  const state = App.page.getState();
  const list = $("#receipts-list");
  if (!state.receipts.length) {
    list.innerHTML = `<li class="empty">No engagement receipts yet. Confirmed receipts stay in this browser by default.</li>`;
    return;
  }
  list.innerHTML = state.receipts.map((receipt) => `
    <li class="receipt" data-receipt-id="${escapeHtml(receipt.id)}">
      <div class="job-head">
        <div>
          <strong>${escapeHtml(receipt.agentName)}</strong>
          <span class="pill">${escapeHtml(receipt.cardType)}</span>
          <span class="pill ${receipt.publication.status === "published" ? "completed" : ""}">${escapeHtml(receipt.publication.status)}</span>
        </div>
        <code>${escapeHtml(receipt.id)}</code>
      </div>
      <p>${escapeHtml(receipt.title)} · ${escapeHtml(receipt.createdAt.slice(0, 10))}</p>
      ${receipt.publication.permalink ? `<p><a href="${escapeHtml(receipt.publication.permalink)}">${escapeHtml(receipt.publication.permalink)}</a></p>` : ""}
      <button type="button" data-action="publish" data-receipt-id="${escapeHtml(receipt.id)}">Publish redacted permalink</button>
    </li>
  `).join("");
}

function renderRoster() {
  $("#roster-list").innerHTML = SPECIALISTS.map((agent) => `
    <article class="specialist">
      <h3>${escapeHtml(agent.name)}</h3>
      <p class="role">${escapeHtml(agent.role)}</p>
      <p>${escapeHtml(agent.availability)}</p>
      <ul>${agent.strengths.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
    </article>
  `).join("");
}

export function renderPage() {
  renderCards();
  renderRoster();
  renderJobs();
  renderReceipts();
}

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function handleCreate(form) {
  const result = App.page.createJobDraft({ cardType: form.dataset.cardType, ...formValues(form) });
  if (!result.ok) {
    statusLine(result.reason, true);
    return;
  }
  form.reset();
  statusLine(`Created ${result.job.id} in this browser. Nothing was sent anywhere.`);
  renderJobs();
}

async function handleRun(jobId) {
  const result = await App.page.runWorkCard({ jobId });
  statusLine(result.ok ? `Ran the work card for ${jobId}.` : result.reason, !result.ok);
  renderJobs();
}

function selectedAgent(jobId) {
  return $(`select[data-job-id="${CSS.escape(jobId)}"]`)?.value || "";
}

function handleShortlist(jobId) {
  const agentId = selectedAgent(jobId);
  const result = App.page.shortlistAgent({ jobId, agentId });
  statusLine(result.ok ? `${result.agent.name} is shortlisted for ${jobId}.` : result.reason, !result.ok);
  renderJobs();
}

function handleConfirm(jobId) {
  const agentId = selectedAgent(jobId) || App.page.job(jobId)?.shortlist[0] || "";
  const agent = agentById(agentId);
  const state = App.page.getState();
  const message = `Confirm a local pilot engagement receipt for ${agent?.name || "this specialist"}?\n\nThis is not payment, payroll or a legally binding contract. The receipt stays in this browser unless you later publish it.`;
  if (!window.confirm(message)) {
    statusLine("Engagement confirmation cancelled.");
    return;
  }
  const result = App.page.confirmEngagement({ jobId, agentId, expectedVersion: state.version, requesterLabel: "Manual page visitor" });
  statusLine(result.ok ? `Receipt ${result.receipt.id} created locally.` : result.reason, !result.ok);
  renderJobs();
  renderReceipts();
}

async function handlePublish(receiptId) {
  const warning = `Publish a redacted copy of receipt ${receiptId} through the local permalink API?\n\nBefore continuing, check that it contains no API keys, passwords, tokens, private URLs or personal details. Secret-shaped text is redacted, but redaction is not a guarantee.`;
  if (!window.confirm(warning)) {
    statusLine("Publishing cancelled. The receipt remains local-only.");
    return;
  }
  const result = await App.page.publishReceipt({ receiptId, acknowledgedSecretRisk: true });
  statusLine(result.ok ? `Published redacted permalink: ${result.permalink}` : result.reason, !result.ok);
  renderReceipts();
}

function bindEvents() {
  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.dataset.action !== "create-job") return;
    event.preventDefault();
    handleCreate(form);
  });
  document.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const action = button.dataset.action;
    if (action === "run-job") handleRun(button.dataset.jobId);
    if (action === "shortlist") handleShortlist(button.dataset.jobId);
    if (action === "confirm") handleConfirm(button.dataset.jobId);
    if (action === "publish") handlePublish(button.dataset.receiptId);
  });
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    renderPage();
    bindEvents();
  });
}
