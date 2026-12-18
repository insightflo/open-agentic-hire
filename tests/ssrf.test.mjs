import assert from "node:assert/strict";
import test from "node:test";
import { createDevServer } from "../server/dev-server.mjs";
import { auditUrl, isBlockedIp, validateAuditUrl } from "../server/ssrf.mjs";

const blocked = [
  "http://localhost/",
  "http://127.0.0.1/",
  "http://10.0.0.8/",
  "http://172.16.4.2/",
  "http://192.168.1.10/",
  "http://169.254.169.254/latest/meta-data",
  "http://[::1]/",
  "http://[fc00::1]/",
  "http://[fe80::1]/",
  "http://[2001:db8::1]/",
  "http://[::ffff:192.168.1.1]/",
  "http://example.local/",
  "https://user:pass@example.com/",
  "ftp://example.com/file",
];

test("SSRF guard rejects local, private, reserved, credentialed and non-http targets", () => {
  for (const url of blocked) {
    const result = validateAuditUrl(url);
    assert.equal(result.ok, false, `${url} unexpectedly passed`);
    assert.match(result.reason, /not allowed|Only public|valid URL|host names/i);
  }
});

test("SSRF guard accepts ordinary public http and https URLs", () => {
  for (const url of ["https://example.com/", "http://8.8.8.8/"]) {
    const result = validateAuditUrl(url);
    assert.equal(result.ok, true, result.reason);
    assert.equal(result.url.href, url);
  }
});

test("IP block classifier covers mapped and IPv6 private ranges", () => {
  for (const ip of ["192.168.0.1", "127.0.0.1", "::1", "fc00::1", "fe80::1", "::ffff:192.168.1.1"]) {
    assert.equal(isBlockedIp(ip), true, ip);
  }
  assert.equal(isBlockedIp("8.8.8.8"), false);
  assert.equal(isBlockedIp("2001:4860:4860::8888"), false);
});

test("auditUrl refuses private targets before any network call", async () => {
  const result = await auditUrl("http://127.0.0.1:8080/");
  assert.equal(result.ok, false);
  assert.match(result.reason, /not allowed/);
});

test("dev server exposes the URL audit API and returns 400 for SSRF attempts", async () => {
  const server = createDevServer({
    auditImpl: async () => ({ ok: false, reason: "injected audit must not be reached for this test" }),
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/url-audit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "http://169.254.169.254/latest/meta-data" }),
    });
    const payload = await response.json();
    assert.equal(response.status, 400);
    assert.equal(payload.ok, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("dev server sends CORS on public discovery files but not on the HTML page", async () => {
  const server = createDevServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const manifest = await fetch(`http://127.0.0.1:${port}/agent-manifest.json`);
    const page = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(manifest.status, 200);
    assert.equal(manifest.headers.get("access-control-allow-origin"), "*");
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("access-control-allow-origin"), null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
