import assert from "node:assert/strict";
import test from "node:test";
import { createDevServer } from "../server/dev-server.mjs";
import { ReceiptStore } from "../server/receipts.mjs";

function validReceipt() {
  return {
    id: "RCP-ABCDEF",
    jobId: "JOB-ABCDEF",
    title: "Launch brief",
    cardType: "doc-brief",
    agentId: "brief-builder",
    agentName: "Brief Builder",
    requesterLabel: "Local visitor",
    scope: { pilotHours: 2, noPayment: true, bindingContract: false },
    artifactSummary: { kind: "document-brief", objective: "Prepare a launch brief." },
    createdAt: "2026-12-16T12:00:00.000Z",
    storage: "local-first",
  };
}

test("receipt permalink API stores only a redacted receipt and serves it with its key", async () => {
  const store = new ReceiptStore({ baseUrl: "http://test.invalid" });
  const server = createDevServer({ receiptStore: store });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const receipt = validReceipt();
    receipt.artifactSummary.objective = "Prepare a brief. token=abcdef123456 should be redacted.";
    const response = await fetch(`http://127.0.0.1:${port}/api/receipts/publish`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ receipt }),
    });
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.equal(payload.ok, true);
    assert.match(payload.permalink, /^http:\/\/test\.invalid\/r\/RCP-ABCDEF\?key=/);

    const permalink = new URL(payload.permalink);
    const page = await fetch(`http://127.0.0.1:${port}${permalink.pathname}${permalink.search}`);
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.match(html, /Hire-an-Agent engagement receipt/);
    assert.match(html, /\[redacted\]/);
    assert.equal(html.includes("abcdef123456"), false);

    const noKey = await fetch(`http://127.0.0.1:${port}${permalink.pathname}`);
    assert.equal(noKey.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("receipt permalink uses the development server\'s actual loopback port", async () => {
  const server = createDevServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/receipts/publish`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ receipt: validReceipt() }),
    });
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.match(payload.permalink, new RegExp(`^http://127\\.0\\.0\\.1:${port}/r/RCP-ABCDEF\\?key=`));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("receipt permalink API rejects malformed ids and leftover secret blocks", async () => {
  const store = new ReceiptStore({ baseUrl: "http://test.invalid" });
  const badId = store.publish({ receipt: { ...validReceipt(), id: "receipt-1" } });
  assert.equal(badId.ok, false);

  const secret = validReceipt();
  secret.privateKey = "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----";
  const published = store.publish({ receipt: secret });
  assert.equal(published.ok, true, published.reason);
  const key = new URL(published.permalink).searchParams.get("key");
  assert.equal(store.read("RCP-ABCDEF", key).receipt.privateKey, "[redacted-private-key]");
});
