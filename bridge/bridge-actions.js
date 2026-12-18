// Actions shared with other agent sites through the bridge. Phase 1 shares only the
// public catalog read; drafts, receipts and engagement writes stay page-local.
import { HirePage } from "../js/app.js";

class HireBridgeActions {
  static registerActions(actions) {
    actions.register({
      name: "get_catalog",
      description: "Read Hire-an-Agent's public work cards, specialist roster, product rules and limitations. This shared bridge read omits the visitor's browser-local jobs and receipts. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => {
        const state = new HirePage().getState();
        return {
          facts: state.facts,
          workCards: state.workCards,
          specialists: state.specialists,
          visibility: "public catalog only; local jobs and receipts are not shared through the bridge",
        };
      },
    });
  }
}

export const registerActions = HireBridgeActions.registerActions;
