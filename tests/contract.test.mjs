import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const json = async (name) => JSON.parse(await readFile(new URL(name, root), "utf8"));
const text = async (name) => readFile(new URL(name, root), "utf8");

test("public manifest, network and discovery files form the conforming contract", async () => {
  const manifest = await json("agent-manifest.json");
  const network = await json("hire_an_agent.network.json");
  const links = await json("links.json");
  const agentMcp = await json("agent-mcp.json");
  const wellKnown = await json(".well-known/nsdeploy.json");
  const wellKnownAgent = await json(".well-known/nsdeploy-agent.json");

  assert.equal(manifest.networks[0].name, "hire_an_agent");
  assert.equal(manifest.networks[0].front_man, "hire_staffing_desk");
  assert.equal(manifest.networks[0].hocon, "./hire_an_agent.network.json");
  assert.equal(manifest.deployment.mode, "static");
  assert.equal(manifest.deployment.self_contained_runtime, true);
  assert.equal(manifest.llm_router.mock, false);
  assert.equal(manifest.llm_router.byok_router, "https://api.otari.ai/api/v1");
  assert.deepEqual(manifest.allowed_peers, []);
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.equal(manifest.linking.protocol, "nsdeploy-link/v1");
  assert.equal(manifest.actions.version, 1);
  assert.equal(manifest.actions.module, "./site-actions.js");
  assert.equal(manifest.actions.bridge, "./bridge/action-bridge.html");

  assert.equal(network.tools[0].name, "hire_staffing_desk");
  assert.equal(network.llm_config.model_name, "alibaba/qwen3.8-flash");
  assert.equal(network.demo_mode, undefined);
  assert.deepEqual(network.metadata.sample_queries, manifest.networks[0].sample_queries);
  assert.equal(network.tools.filter((agent) => agent.toolbox).length, manifest.actions.agentTools.length);

  assert.deepEqual(links.networks, { hire_an_agent: {} });
  assert.equal(agentMcp.network, "hire_an_agent");
  assert.deepEqual(wellKnown, manifest.linking);
  assert.deepEqual(wellKnownAgent, manifest.agent_mcp);

  for (const file of [
    "runtime/index.js",
    "runtime/LICENSE.txt",
    "bridge/action-bridge.html",
    "bridge/agent-manifest.json",
    "bridge/bridge-actions.js",
    "site-actions.js",
    "index.html",
  ]) {
    await access(new URL(file, root));
  }
});

test("published network and manifest contain no unfilled template placeholders or secrets", async () => {
  const combined = `${await text("agent-manifest.json")}\n${await text("hire_an_agent.network.json")}`;
  assert.equal(/<Site name>|<network_name>|TODO:|sk-[A-Za-z0-9_-]{8,}|otk_[A-Za-z0-9_-]{8,}/.test(combined), false);
});

test("bridge shares only the public catalog read", async () => {
  const bridgeManifest = await json("bridge/agent-manifest.json");
  const bridgeActions = await text("bridge/bridge-actions.js");
  assert.equal(bridgeManifest.actions.module, "./bridge-actions.js");
  assert.match(bridgeActions, /name: "get_catalog"/);
  assert.equal(bridgeActions.includes('name: "confirm_engagement"'), false);
  assert.equal(bridgeActions.includes('name: "publish_receipt"'), false);
});
