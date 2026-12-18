// Production entry point: serve the static agentic site and its two public APIs.
// PUBLIC_BASE_URL is the public HTTPS origin used for published receipt permalinks.
import { createDevServer } from "./dev-server.mjs";

const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 8080);
const publicBaseUrl = process.env.PUBLIC_BASE_URL || undefined;
const server = createDevServer(publicBaseUrl ? { publicBaseUrl } : {});

server.listen(port, host, () => {
  const address = server.address();
  const actualPort = address && typeof address === "object" ? address.port : port;
  const base = publicBaseUrl || `http://${host}:${actualPort}`;
  console.log(`Hire-an-Agent listening at ${base}`);
});
