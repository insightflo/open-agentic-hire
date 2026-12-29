// SSRF guard and read-only URL audit helper. The guard resolves a host once, rejects
// non-public addresses, and pins the request to the accepted address so a later DNS
// answer cannot rebound the request to an internal target.
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";

const MAX_REDIRECTS = 4;
const MAX_BYTES = 64 * 1024;
const TIMEOUT_MS = 5000;
const BLOCKED_HOSTNAMES = new Set(["localhost", "localhost.localdomain"]);
const BLOCKED_SUFFIXES = [".local", ".internal", ".lan", ".home", ".corp", ".intranet", ".localhost"];

function ipv4Parts(ip) {
  const parts = ip.split(".").map((part) => Number(part));
  return parts.length === 4 && parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255) ? parts : null;
}

function expandIPv6(ip) {
  let value = ip.toLowerCase();
  if (value.includes("%")) return null;
  const tail = value.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const parts = ipv4Parts(tail[1]);
    if (!parts) return null;
    const high = ((parts[0] << 8) | parts[1]).toString(16);
    const low = ((parts[2] << 8) | parts[3]).toString(16);
    value = `${value.slice(0, tail.index)}::ffff:${high}:${low}`;
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":").filter(Boolean) : [];
  if (left.length + right.length > 8) return null;
  const missing = halves.length === 2 ? 8 - left.length - right.length : 0;
  const groups = [...left, ...Array(missing).fill("0"), ...right];
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return groups.map((group) => parseInt(group, 16));
}

function ipv4Blocked(ip) {
  const parts = ipv4Parts(ip);
  if (!parts) return true;
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0)
    || (a === 192 && b === 0 && parts[2] === 2)
    || (a === 192 && b === 0 && parts[2] === 0)
    || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51 && parts[2] === 100)
    || (a === 203 && b === 0 && parts[2] === 113)
    || a >= 240;
}

function ipv6Blocked(ip) {
  const groups = expandIPv6(ip);
  if (!groups) return true;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  const allZeroExceptLast = groups.slice(0, 7).every((group) => group === 0);
  if (groups.every((group) => group === 0)) return true; // unspecified
  if (allZeroExceptLast && g7 === 1) return true; // loopback
  if ((g0 & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((g0 & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((g0 & 0xff00) === 0xff00) return true; // multicast
  if (g0 === 0x2001 && g1 === 0x0db8) return true; // documentation
  if (g0 === 0x2002) return true; // 6to4 can embed private IPv4; not needed for this audit
  if (g0 === 0x0064 && g1 === 0xff9b) return true; // NAT64 translation prefix; reject rather than decode policy
  if (groups.slice(0, 5).every((group) => group === 0) && g5 === 0xffff) {
    const ipv4 = `${(g6 >> 8) & 255}.${g6 & 255}.${(g7 >> 8) & 255}.${g7 & 255}`;
    return ipv4Blocked(ipv4);
  }
  // This MVP intentionally accepts global unicast only.
  return (g0 & 0xe000) !== 0x2000;
}

export function isBlockedIp(ip) {
  const family = net.isIP(ip);
  if (family === 4) return ipv4Blocked(ip);
  if (family === 6) return ipv6Blocked(ip);
  return true;
}

export function validateAuditUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2048 || !raw.trim()) {
    return { ok: false, reason: "Give one public http or https URL." };
  }
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, reason: "The value is not a valid URL." };
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    return { ok: false, reason: "Only public http and https URLs are allowed." };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "URLs with embedded credentials are not allowed." };
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!hostname || hostname.includes("%") || BLOCKED_HOSTNAMES.has(hostname) || BLOCKED_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    return { ok: false, reason: "Local and internal host names are not allowed." };
  }
  const ipFamily = net.isIP(hostname);
  if (ipFamily && isBlockedIp(hostname)) {
    return { ok: false, reason: "Private, loopback, reserved, documentation and non-global IP addresses are not allowed." };
  }
  return { ok: true, url };
}

async function resolvePublicAddress(hostname) {
  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) throw new Error("Private, loopback, reserved, documentation and non-global IP addresses are not allowed.");
    return { address: hostname, family: net.isIP(hostname) };
  }
  let records;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error("The host name could not be resolved.");
  }
  const publicRecords = records.filter((record) => !isBlockedIp(record.address));
  if (!publicRecords.length) {
    throw new Error("The host name resolves only to private, loopback, reserved or non-public addresses.");
  }
  return publicRecords[0];
}

function requestOnce(url, pinned) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    const started = Date.now();
    const request = transport.request(url, {
      method: "GET",
      timeout: TIMEOUT_MS,
      lookup: (_hostname, options, callback) => {
        // Node >= 24 passes options.all for happy-eyeballs; both callback shapes pin the same address.
        if (options && options.all) {
          callback(null, [{ address: pinned.address, family: pinned.family }]);
          return;
        }
        callback(null, pinned.address, pinned.family);
      },
      headers: {
        "user-agent": "open-agentic-hire-url-audit/0.1 (+read-only)",
        accept: "text/html,application/json,text/plain;q=0.8,*/*;q=0.5",
        "accept-encoding": "identity",
      },
    }, (response) => {
      const chunks = [];
      let bytes = 0;
      let finished = false;
      const finish = (truncated = false) => {
        if (finished) return;
        finished = true;
        resolve({
          statusCode: response.statusCode || 0,
          finalUrl: url.href,
          redirects: [],
          headers: {
            contentType: response.headers["content-type"] || null,
            server: response.headers["server"] || null,
            location: response.headers["location"] || null,
          },
          bodyPreview: Buffer.concat(chunks).toString("utf8").slice(0, 500),
          bytesRead: bytes,
          truncated,
          elapsedMs: Date.now() - started,
        });
      };
      response.on("data", (chunk) => {
        if (bytes < MAX_BYTES) chunks.push(chunk);
        bytes += chunk.length;
        if (bytes >= MAX_BYTES) {
          response.destroy();
          finish(true);
        }
      });
      response.on("end", () => finish(false));
      response.on("error", (error) => {
        if (!finished && bytes < MAX_BYTES) {
          finished = true;
          reject(error);
        } else {
          finish(true);
        }
      });
    });
    request.on("timeout", () => {
      request.destroy(new Error("The target did not answer within 5 seconds."));
    });
    request.on("error", (error) => reject(error));
    request.end();
  });
}

async function auditRedirectChain(startUrl) {
  const redirects = [];
  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const validation = validateAuditUrl(current.href);
    if (!validation.ok) throw new Error(validation.reason);
    const hostname = validation.url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    const pinned = await resolvePublicAddress(hostname);
    const result = await requestOnce(validation.url, pinned);
    result.redirects = [...redirects];
    if (![301, 302, 303, 307, 308].includes(result.statusCode) || !result.headers.location) {
      return result;
    }
    const next = new URL(result.headers.location, validation.url);
    redirects.push({ from: validation.url.href, to: next.href, statusCode: result.statusCode });
    current = next;
  }
  throw new Error(`Too many redirects; stopped after ${MAX_REDIRECTS + 1} hops.`);
}

export async function auditUrl(raw) {
  const validation = validateAuditUrl(raw);
  if (!validation.ok) return validation;
  try {
    const audit = await auditRedirectChain(validation.url);
    return { ok: true, audit };
  } catch (error) {
    return { ok: false, reason: error.message || "The URL audit failed." };
  }
}

export const __test__ = {
  expandIPv6,
  ipv4Blocked,
  ipv6Blocked,
};
