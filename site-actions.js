// Registers Hire-an-Agent's page operations with the browser runtime. The assistant and
// the manual page call the same methods on App.page, so one set of validation rules applies.
import { App } from "./js/app.js";

const noExtra = { type: "object", additionalProperties: false, properties: {} };

class HireSiteActions {
  static registerActions(actions) {
    actions.register(HireSiteActions.catalogAction());
    actions.register(HireSiteActions.createDraftAction());
    actions.register(HireSiteActions.runCardAction());
    actions.register(HireSiteActions.shortlistAction());
    actions.register(HireSiteActions.confirmAction());
    actions.register(HireSiteActions.receiptAction());
    actions.register(HireSiteActions.publishAction());
  }

  static catalogAction() {
    return {
      name: "get_catalog",
      description: "Read the three work cards, specialist roster, page rules, current job drafts, shortlists, state version and local receipts. Changes nothing. Call it before answering product facts or choosing IDs, and again in any turn that changes state.",
      effect: "read",
      inputSchema: noExtra,
      execute: () => App.page.getState(),
    };
  }

  static createDraftAction() {
    return {
      name: "create_job_draft",
      description: "Create a local job draft for one of the three work cards: doc-brief, file-triage or url-healthcheck. The input is the rough notes, pasted file listing, or one public URL. It stays in browser storage and does not run the work card yet.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["cardType", "title", "input"],
        properties: {
          cardType: { type: "string", enum: ["doc-brief", "file-triage", "url-healthcheck"], description: "The work card id." },
          title: { type: "string", minLength: 2, maxLength: 120, description: "A short visitor-facing job title." },
          input: { type: "string", minLength: 1, maxLength: 12000, description: "Rough notes, a pasted file listing, or one public http/https URL depending on cardType." },
          notes: { type: "string", maxLength: 1000, description: "Optional constraints or context. Never include passwords or API keys." },
        },
      },
      execute: (args) => App.page.createJobDraft(args),
    };
  }

  static runCardAction() {
    return {
      name: "run_work_card",
      description: "Run the work card for an existing job draft. Document brief and file triage run locally. URL healthcheck calls the site's read-only local audit API and refuses private or unreachable targets. Returns the completed artifact or ok false with the reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["jobId"],
        properties: {
          jobId: { type: "string", minLength: 4, maxLength: 30, description: "Job id from website_get_catalog or website_create_job_draft." },
        },
      },
      execute: (args) => App.page.runWorkCard(args),
    };
  }

  static shortlistAction() {
    return {
      name: "shortlist_agent",
      description: "Shortlist a specialist for a completed job when their cardTypes cover the job's work card. Returns the updated job or ok false with the reason. Changes only browser-local state.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["jobId", "agentId"],
        properties: {
          jobId: { type: "string", minLength: 4, maxLength: 30, description: "Job id from the catalog." },
          agentId: { type: "string", enum: ["brief-builder", "file-foreman", "uptime-scout"], description: "Specialist id from the catalog." },
        },
      },
      execute: (args) => App.page.shortlistAgent(args),
    };
  }

  static confirmAction() {
    return {
      name: "confirm_engagement",
      description: "Create a browser-local engagement receipt for a completed job and a shortlisted specialist. The browser asks the visitor to confirm first. This is not payment, payroll or a legally binding contract. In the same turn, first call website_get_catalog and use its current version as expectedVersion.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["jobId", "agentId", "expectedVersion"],
        properties: {
          jobId: { type: "string", minLength: 4, maxLength: 30, description: "Completed job id." },
          agentId: { type: "string", enum: ["brief-builder", "file-foreman", "uptime-scout"], description: "Shortlisted specialist id." },
          expectedVersion: { type: "integer", minimum: 0, maximum: 1000000, description: "Current state version read in this turn." },
          requesterLabel: { type: "string", maxLength: 120, description: "Optional short label for the visitor, not a legal name or contact detail." },
        },
      },
      execute: (args) => App.page.confirmEngagement(args),
    };
  }

  static receiptAction() {
    return {
      name: "get_receipt",
      description: "Read one browser-local engagement receipt by id, including whether it is still local-only or has an opt-in permalink. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["receiptId"],
        properties: {
          receiptId: { type: "string", minLength: 4, maxLength: 30, description: "Receipt id such as RCP-XXXXXX." },
        },
      },
      execute: (args) => App.page.getReceipt(args),
    };
  }

  static publishAction() {
    return {
      name: "publish_receipt",
      description: "Publish a redacted copy of one local receipt through the local permalink API after explicit opt-in. The browser asks the visitor to confirm. If secret-shaped text is found, the action refuses unless overrideSecretWarning is true. Never use it for real secrets.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["receiptId", "acknowledgedSecretRisk"],
        properties: {
          receiptId: { type: "string", minLength: 4, maxLength: 30, description: "Receipt id from the catalog or confirmation receipt." },
          acknowledgedSecretRisk: { type: "boolean", description: "Must be true after the visitor reviews the secret-pattern warning and chooses public permalink opt-in." },
          overrideSecretWarning: { type: "boolean", description: "Only true when the visitor explicitly says the secret-pattern warning is a false positive." },
        },
      },
      execute: (args) => App.page.publishReceipt(args),
    };
  }
}

export const registerActions = HireSiteActions.registerActions;
