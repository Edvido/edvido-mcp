import express from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { brandOf, createServer } from "./server.js";
import { ACCOUNT_TOKEN_RE, ONBOARD_TOKEN_RE, OnboardAuthError, createAccountServer, createOnboardServer, explainOnboardError, getOnboardSession } from "./onboard.js";
import { HANDOFF_INVALID, buildClientHandoff, buildHandoff } from "./onboard-handoff.js";

const PUBLIC_BASE = (process.env.MCP_PUBLIC_BASE ?? "https://mcp.edvido.com").replace(/\/$/, "");

// Dokploy/Traefik varsayılan olarak 3000'e proxy'liyor; PORT env'i ile override edilebilir.
const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? "0.0.0.0";

const app = express();
app.use(express.json({ limit: "1mb" }));

// Claude connector'ı ve ChatGPT tarayıcı içi istemcileri CORS ön kontrolü yapıyor.
// mcp-session-id header'ı expose edilmezse istemci oturumu takip edemez.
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

/** İstemcinin IP'si: Cloudflare başlığı, yoksa proxy zincirinin ilk adresi. */
const clientIp = (req: express.Request) =>
  String(req.headers["cf-connecting-ip"] ?? String(req.headers["x-forwarded-for"] ?? "").split(",")[0] ?? "").trim() ||
  req.socket.remoteAddress ||
  "unknown";

/** İsteğin geldiği alan adı (Traefik arkasında X-Forwarded-Host). */
const hostOf = (req: express.Request) =>
  String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "").split(",")[0].split(":")[0].trim();

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

/**
 * Stateless Streamable HTTP: her istek için yeni server + transport.
 * Oturum durumu tutmuyoruz — tool'lar salt okunur ve idempotent olduğu için
 * gereksiz; birden fazla replica arkasında sticky session ihtiyacı da doğmuyor.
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
 * Ajans "AI ile hızlı kurulum": POST /onboard/<edvob_...> (claude.ai / ChatGPT connector başlık
 * veremediği için anahtar yolda) ya da POST /onboard + Authorization: Bearer edvob_...
 * Anahtar burada yalnız biçim kontrolünden geçer; asıl doğrulama API'de (OnboardAuth/exchange).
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
// Genel hesap bağlantısı (IT-1912): panelden alınan edvmk_ anahtarı, ajans ya da marka.
app.post("/account", keyHandler("account"));
app.post("/account/:token", keyHandler("account"));

// Stateless modda sunucudan istemciye açılan stream ve oturum sonlandırma yok.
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
// GET /account/<edvmk_...> (ve eski /onboard/<edvob_...>): MCP istemcisi (Accept: text/event-stream) için 405; tarayıcı / AI web-fetch
// için kurulum görev belgesi (Markdown). Panel prompt'u yalnız "bu linki oku ve görevi yap" der.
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
