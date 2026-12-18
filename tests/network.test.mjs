import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";

const root = new URL("../", import.meta.url);

test("resolved agent network passes the copied runtime validator", async () => {
  const config = JSON.parse(await readFile(new URL("hire_an_agent.network.json", root), "utf8"));
  const network = new AgentNetwork(config, "hire_an_agent");
  const result = validateNetwork(network);
  assert.deepEqual(result.errors, []);
  assert.equal(network.findFrontMan(), "hire_staffing_desk");
  assert.deepEqual(result.externals, []);
  assert.deepEqual(result.mcps, []);
});

test("front agent delegates writes and specialists own disjoint responsibilities", async () => {
  const config = JSON.parse(await readFile(new URL("hire_an_agent.network.json", root), "utf8"));
  const network = new AgentNetwork(config, "hire_an_agent");
  const front = network.getAgentSpec("hire_staffing_desk");
  const intake = network.getAgentSpec("job_intake_specialist");
  const receipts = network.getAgentSpec("engagement_receipt_desk");

  assert.ok(front.tools.includes("job_intake_specialist"));
  assert.ok(front.tools.includes("engagement_receipt_desk"));
  assert.equal(front.tools.includes("website_create_job_draft"), false);
  assert.ok(intake.tools.includes("website_create_job_draft"));
  assert.ok(intake.tools.includes("website_run_work_card"));
  assert.ok(receipts.tools.includes("website_confirm_engagement"));
  assert.ok(receipts.tools.includes("website_publish_receipt"));
  assert.match(front.instructions, /Never ask for passwords or payment card details/);
  assert.match(front.instructions, /cannot take payment/);
  assert.match(front.instructions, /external peer networks in Phase 1/);
});
