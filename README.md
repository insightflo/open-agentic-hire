# Hire-an-Agent / open-agentic-hire

Phase 1 MVP for the Open Agentic Web Challenge 2027. It is an agentic website for an **agent staffing agency**: a visitor picks one of three bounded work cards, creates a browser-local draft, runs the card, shortlists an internal specialist, and confirms a local-first engagement receipt.

**Live site:** https://open-agentic-hire.insightflo.si/

## What is implemented

- Static agentic website in `index.html`, `styles.css`, `js/` and `site.js`
- Copied conforming browser runtime in `runtime/`
- Public discovery files:
  - `agent-manifest.json`
  - `hire_an_agent.network.json`
  - `links.json`
  - `agent-mcp.json`
  - `.well-known/nsdeploy.json`
  - `.well-known/nsdeploy-agent.json`
- Action bridge in `bridge/`, sharing only the public catalog read in Phase 1
- Seven page actions: catalog read, draft creation, work-card run, specialist shortlist, local engagement receipt, receipt read, opt-in redacted permalink publish
- Hosted Otari default router plus the runtime's BYOK provider settings UI
- Node server with:
  - `POST /api/url-audit` — read-only public URL check with SSRF guard, redirect revalidation, DNS pinning, response byte cap and timeout
  - `POST /api/receipts/publish` — opt-in redacted receipt permalink store, local in-memory Phase 1 implementation
  - `GET /r/<receipt-id>?key=...` — permalink page requiring its unguessable key

## Work cards

1. **Document brief** — rough notes become a structured one-page brief artifact.
2. **File triage** — pasted file listings are classified locally; secret-shaped names are flagged, never moved or deleted.
3. **URL healthcheck** — one public `http`/`https` URL is checked through the read-only audit API.

## Local development

Requires Node 22 or newer.

```sh
npm run build   # regenerate conforming network/discovery/bridge files
npm run check   # verify generated files are current
npm test        # contract, network, action, receipt and SSRF tests
npm run serve   # serve the site and local APIs on 127.0.0.1:8080
```

Then open `http://127.0.0.1:8080/`.

## Public deployment

The live HTTPS site is https://open-agentic-hire.insightflo.si/.

```sh
HOST=127.0.0.1 PORT=8080 PUBLIC_BASE_URL=https://open-agentic-hire.insightflo.si npm start
```

`PUBLIC_BASE_URL` sets the origin used in published receipt permalinks. `HOST` and `PORT` configure the listener; the included `Dockerfile` runs the same server on port 8080. Receipt permalinks are held in memory and reset when the process restarts.

## Conformance

Checked on the public HTTPS URL with the upstream `conformance/check_site.mjs`: **PASS** (26 pass, 2 info, no warning or fail). The real model request was skipped because `CONFORMANCE_OTARI_API_KEY` was not set, and the page check did not observe the ask-before-irreversible step for `website_confirm_engagement` and `website_publish_receipt` (both returned an error without sending anything).

## Safety boundaries

- No payment, payroll, identity verification or legally binding contract.
- No deletion or movement of user files.
- No private-system access and no credential collection.
- The URL audit accepts only public `http`/`https` URLs. It rejects loopback, private, link-local, multicast, documentation, reserved and common internal host names; redirects are validated again.
- Receipts are browser-local by default. Publishing is opt-in, irreversible in the product flow, redacted, secret-pattern checked and key-bearing.
- Phase 1 makes no external peer-network calls. Curated peers and the self-hosted second-origin fallback are a later milestone.
- The assistant runtime stores provider keys in the visitor's browser. Do not paste keys into job input, receipts, tests or documentation.

## Upstream runtime provenance

`runtime/` and `tools/scripts/` are copied from the agentic-web `agentify-website` skill at upstream commit `5aa9057`, Apache-2.0. They intentionally are **not** a fresh nsdeploy checkout. See `NOTICE` and `runtime/README.md`.
