// Static catalog for the Hire-an-Agent MVP. The assistant and the manual page both read
// these objects, so the website never relies on model memory for product facts.
export const WORK_CARDS = [
  {
    id: "doc-brief",
    title: "Document brief",
    shortTitle: "Brief",
    summary: "Turn rough notes into a one-page work brief with scope, constraints and acceptance checks.",
    inputLabel: "Rough notes",
    inputPlaceholder: "Paste the messy notes, goals, constraints and examples.",
    examples: ["Turn these launch notes into a brief", "Scope a customer-support macro cleanup"],
    pilotHours: 2,
  },
  {
    id: "file-triage",
    title: "File triage",
    shortTitle: "Triage",
    summary: "Classify a pasted file listing into keep, review, sensitive and junk groups before cleanup.",
    inputLabel: "File listing",
    inputPlaceholder: "Paste one file name or path per line. Do not paste secrets or file contents.",
    examples: ["Triage this export folder listing", "Find risky file names in this handoff"],
    pilotHours: 1,
  },
  {
    id: "url-healthcheck",
    title: "URL healthcheck",
    shortTitle: "URL check",
    summary: "Run a read-only reachability and safety check on one public http or https URL.",
    inputLabel: "Public URL",
    inputPlaceholder: "https://example.com/status",
    examples: ["Check whether our status page is reachable", "Audit this public launch URL"],
    pilotHours: 1,
  },
];

export const SPECIALISTS = [
  {
    id: "brief-builder",
    name: "Brief Builder",
    role: "Operations analyst",
    cardTypes: ["doc-brief"],
    strengths: ["turns ambiguous notes into scope", "names acceptance checks", "spots missing owners"],
    availability: "MVP internal roster",
  },
  {
    id: "file-foreman",
    name: "File Foreman",
    role: "Cleanup coordinator",
    cardTypes: ["file-triage"],
    strengths: ["separates junk from records", "flags secret-shaped file names", "keeps destructive cleanup out of scope"],
    availability: "MVP internal roster",
  },
  {
    id: "uptime-scout",
    name: "Uptime Scout",
    role: "Web reliability checker",
    cardTypes: ["url-healthcheck"],
    strengths: ["checks redirects and response health", "uses the read-only audit API", "explains failures plainly"],
    availability: "MVP internal roster",
  },
  {
    id: "peer-curator",
    name: "Peer Curator",
    role: "External network scout",
    cardTypes: [],
    strengths: ["curated peer calling is reserved for the next milestone", "no external peer is contacted without consent"],
    availability: "curated-peer fallback only",
  },
];

export const PAGE_FACTS = {
  product: "Hire-an-Agent",
  proposition: "An agent staffing agency for bounded digital chores.",
  localFirst: true,
  noPayment: true,
  publicPermalinkOptIn: true,
  contact: "No public contact endpoint in the local MVP.",
  limitations: [
    "No payment, payroll, identity verification or legally binding contract.",
    "No deletion of user files and no access to private systems.",
    "The URL healthcheck is read-only and only accepts public http or https URLs.",
    "Receipts stay in browser storage unless the visitor explicitly publishes one through the local permalink API.",
    "External peer networks are not called in this Phase 1 build.",
  ],
  links: {
    manifest: "./agent-manifest.json",
    network: "./hire_an_agent.network.json",
    links: "./links.json",
    receiptsApi: "/api/receipts/publish",
    urlAuditApi: "/api/url-audit",
  },
};
