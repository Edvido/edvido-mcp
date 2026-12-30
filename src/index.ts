import express from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { brandOf, createServer } from "./server.js";
import { ACCOUNT_TOKEN_RE, ONBOARD_TOKEN_RE, OnboardAuthError, createAccountServer, createOnboardServer, explainOnboardError, getOnboardSession } from "./onboard.js";
import { HANDOFF_INVALID, buildClientHandoff, buildHandoff } from "./onboard-handoff.js";

const PUBLIC_BASE = (process.env.MCP_PUBLIC_BASE ?? "https://mcp.edvido.com").replace(/\/$/, "");

// The reverse proxy forwards to 3000 by default; override with the PORT variable.
const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? "0.0.0.0";

const app = express();
app.use(express.json({ limit: "1mb" }));

// The Claude connector and in-browser ChatGPT clients send a CORS preflight.
// Without exposing the mcp-session-id header the client cannot follow the session.
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept, Authorization, mcp-session-id, mcp-protocol-version");
  res.setHeader("Access-Control-Expose-Headers", "mcp-session-id");

  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }

  next();
});

/** Client IP: the Cloudflare header, otherwise the first address of the proxy chain. */
const clientIp = (req: express.Request) =>
  String(req.headers["cf-connecting-ip"] ?? String(req.headers["x-forwarded-for"] ?? "").split(",")[0] ?? "").trim() ||
  req.socket.remoteAddress ||
  "unknown";

/** Host name of the request (X-Forwarded-Host behind the reverse proxy). */
const hostOf = (req: express.Request) =>
  String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "").split(",")[0].split(":")[0].trim();

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

/**
 * Stateless Streamable HTTP: a new server and transport for every request.
 * No session state is kept: the tools do not need it, and several replicas
 * can run behind a load balancer without sticky sessions.
 */
app.post("/mcp", async (req, res) => {
  const server = createServer(clientIp(req), brandOf(hostOf(req)));
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });

  res.on("close", () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error("MCP request failed", error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      });
    }
  }
});

/**
 * Key-based endpoints: POST /account/<key> (chat connectors cannot send headers,
 * so the key is in the path) or POST /account with Authorization: Bearer <key>.
 * Only the format of the key is checked here; the API validates it on exchange.
 */
const keyHandler = (type: "onboard" | "account") => async (req: express.Request, res: express.Response) => {
  const pattern = type === "account" ? ACCOUNT_TOKEN_RE : ONBOARD_TOKEN_RE;
  const auth = req.headers.authorization ?? "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : undefined;
  const fromPath = typeof req.params.token === "string" ? decodeURIComponent(req.params.token) : undefined;
  const token = [bearer, fromPath].find((t) => t && pattern.test(t));
  if (!token) {
    res.status(401).json({ jsonrpc: "2.0", error: { code: -32001, message: "Unauthorized: a valid Edvido connection key is required" }, id: null });
    return;
  }

  let session;
  try {
    session = await getOnboardSession(token);
  } catch (e) {
    res.status(401).json({ jsonrpc: "2.0", error: { code: -32001, message: explainOnboardError(e) }, id: null });
    return;
  }

  const server = type === "account" ? createAccountServer(session) : createOnboardServer(session);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error("Onboard MCP request failed", error);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
    }
  }
};

app.post("/onboard", keyHandler("onboard"));
app.post("/onboard/:token", keyHandler("onboard"));
// Account connection: a key created in the panel, for an agency or a brand.
app.post("/account", keyHandler("account"));
app.post("/account/:token", keyHandler("account"));

// In stateless mode there is no server-to-client stream and no session termination.
const methodNotAllowed = (_req: express.Request, res: express.Response) => {
  res.status(405).json({
    jsonrpc: "2.0",
    error: { code: -32000, message: "Method not allowed. This server is stateless; use POST /mcp." },
    id: null,
  });
};

app.get("/mcp", methodNotAllowed);
app.delete("/mcp", methodNotAllowed);
app.get("/onboard", methodNotAllowed);
app.get("/account", methodNotAllowed);
app.delete("/account/:token", methodNotAllowed);
// GET /account/<key> (and the legacy /onboard/<key>): 405 for MCP clients (Accept: text/event-stream); for a browser or an
// assistant's web fetch it returns the setup instructions (Markdown). The panel prompt only says "read this link and do the task".
const handoff = (type: "onboard" | "account") => async (req: express.Request, res: express.Response) => {
  if (String(req.headers.accept ?? "").includes("text/event-stream")) return methodNotAllowed(req, res);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.type("text/markdown; charset=utf-8");
  const token = decodeURIComponent(String(req.params.token ?? ""));
  if (!(type === "account" ? ACCOUNT_TOKEN_RE : ONBOARD_TOKEN_RE).test(token)) {
    res.status(404).send(HANDOFF_INVALID);
    return;
  }
  try {
    const session = await getOnboardSession(token);
    const base = brandOf(hostOf(req)) === "dijitalajanslar" ? "https://mcp.dijitalajanslar.com" : PUBLIC_BASE;
    const url = `${base}/${type}/${token}`;
    res.send(session.kind === "client" ? buildClientHandoff(session, url) : buildHandoff(session, url));
  } catch (e) {
    if (e instanceof OnboardAuthError) {
      res.status(404).send(HANDOFF_INVALID);
      return;
    }
    console.error("Onboard handoff failed", e);
    res.status(503).send(`# Temporarily unavailable\n\n${explainOnboardError(e)}\nTry again in a minute.\n`);
  }
};
app.get("/onboard/:token", handoff("onboard"));
app.get("/account/:token", handoff("account"));
app.delete("/onboard/:token", methodNotAllowed);

app.listen(PORT, HOST, () => {
  console.log(`edvido MCP server listening on ${HOST}:${PORT} (POST /mcp)`);
});
