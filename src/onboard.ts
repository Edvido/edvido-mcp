// "AI quick setup": the agency pastes the prompt from its panel into its own assistant;
// this endpoint fills in the profile ON BEHALF of the agency through the panel API.
//
// Identity: personal key → POST {API}/OnboardAuth/exchange (X-Mcp-Server-Key) → a short-lived
// agency token. With that token the API allows only the listed endpoints;
// payments, wallet and password are not available here at all.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AGENCY_INSTRUCTIONS, CLIENT_INSTRUCTIONS, registerAgencyTools, registerClientTools } from "./account-tools.js";
import { API_BASE, SERVER_KEY, readJson, type Envelope } from "./http.js";
import { ONBOARD_INSTRUCTIONS, registerOnboardTools } from "./onboard-tools.js";

const TIMEOUT_MS = Number(process.env.EDVIDO_ONBOARD_TIMEOUT_MS ?? 30000);
// The AI profile preview crawls the website; the API limit is 160 seconds.
const PREFILL_TIMEOUT_MS = 170000;

export const ACCOUNT_TOKEN_RE = /^edvmk_[A-Za-z0-9_-]{20,}$/;
export const ONBOARD_TOKEN_RE = /^edvob_[A-Za-z0-9_-]{20,}$/;

export type OnboardSession = {
  jwt: string;
  /** The real person (the member, when the user is a workspace member). */
  userId: string;
  /** Agency account (workspace owner); sent as X-Edvido-Workspace-Id, the role is resolved from it. */
  workspaceId: string;
  project: string;
  channel: string;
  companyName?: string;
  /** Empty = setup key; "agency" | "client" = account key. */
  kind?: "agency" | "client";
  language: string;
  expiresAt: number;
};

export class OnboardAuthError extends Error {}
export class OnboardApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const sessions = new Map<string, OnboardSession>();

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function getOnboardSession(token: string): Promise<OnboardSession> {
  if (!SERVER_KEY) throw new OnboardApiError("Server is not configured (ONBOARD_SERVER_KEY).", 500);
  const key = await sha256(token);
  const now = Date.now();
  const cached = sessions.get(key);
  if (cached && cached.expiresAt - 5 * 60_000 > now) return cached;

  const res = await fetch(`${API_BASE}/OnboardAuth/exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "X-Mcp-Server-Key": SERVER_KEY },
    body: JSON.stringify({ Token: token }),
  });
  const { text, body: env } = await readJson<Envelope<{
    Token: string; UserId: string; WorkspaceId?: string; Project: string; Channel: string; CompanyName?: string; Kind?: "agency" | "client" | null; Language: string; ExpiresAt: string;
  }>>(res);
  if (!res.ok || !env?.Data?.Token) {
    sessions.delete(key);
    if (res.status === 401 || res.status === 403 || env?.StatusCode === 401) {
      throw new OnboardAuthError(
        "Setup key is invalid, expired or revoked. Create a new one in the agency panel (AI quick setup card).",
      );
    }
    throw new OnboardApiError(`Setup key check failed (${res.status}): ${env?.Message ?? text.slice(0, 200)}`, res.status);
  }
  const d = env.Data;
  const s: OnboardSession = {
    jwt: d.Token,
    userId: d.UserId,
    workspaceId: d.WorkspaceId || d.UserId,
    project: d.Project,
    channel: d.Channel,
    companyName: d.CompanyName,
    kind: d.Kind ?? undefined,
    language: d.Language,
    expiresAt: Date.parse(d.ExpiresAt.endsWith("Z") ? d.ExpiresAt : d.ExpiresAt + "Z") || now + 55 * 60_000,
  };
  sessions.set(key, s);
  if (sessions.size > 1000) for (const [k, v] of sessions) if (v.expiresAt < now) sessions.delete(k);
  return s;
}

export type CallOptions = {
  /** List endpoints: returns { total, items }. */
  paged?: boolean;
  conflictIsData?: boolean;
  query?: Record<string, unknown>;
  body?: unknown;
  timeoutMs?: number;
  /** Portal-Edit-Language: which translation the description / website / banner / presentation is written to ("tr" | "en"). */
  editLanguage?: "tr" | "en";
};

/** Default edit language of the site: English for Global, Turkish for TR and DAX. */
export const defaultEditLanguage = (s: OnboardSession): "tr" | "en" => (s.project === "EdvidoGlobal" ? "en" : "tr");

function buildQuery(q?: Record<string, unknown>) {
  if (!q) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) v.forEach((x) => sp.append(k, String(x)));
    else sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/** Panel call on behalf of the agency. path: "v1/Provider/description". Returns Data ({result, message} when there is a Message). */
export async function agencyCall<T = unknown>(s: OnboardSession, method: string, path: string, opts: CallOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}/${path.replace(/^\//, "")}${buildQuery(opts.query)}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "Accept-Language": s.language,
        "x-api-version": "v1",
        Authorization: `Bearer ${s.jwt}`,
        Channel: s.channel,
        Project: s.project,
        "Portal-Edit-Language": opts.editLanguage ?? defaultEditLanguage(s),
        "X-Edvido-Workspace-Id": s.workspaceId,
        "User-Agent": "edvido-mcp-onboard/1.0",
      },
      body: opts.body === undefined || method === "GET" ? undefined : JSON.stringify(opts.body),
      signal: controller.signal,
    });
    const { text, body: env } = await readJson<Envelope<T>>(res);
    const status = env?.StatusCode && env.StatusCode >= 400 ? env.StatusCode : res.status;
    if (status === 401) throw new OnboardAuthError("Session expired or the setup key was revoked. Create a new key in the panel.");
    // POST v1/Message: when the conversation already exists the API answers 409 with its id; that is not an error.
    if (status === 409 && opts.conflictIsData && env?.Data) return env.Data as T;
    if (status === 403) {
      throw new OnboardApiError(
        `Not allowed: ${method} ${path}. ${env?.Message ?? ""} Either the project is not unlocked for this agency yet, or this is only possible in the panel.`,
        403,
      );
    }
    if (!res.ok || status >= 400 || (env && env.IsSuccessful === false && (env.Data === undefined || env.Data === null))) {
      const why = [env?.Message, ...(env?.ValidationErrors ?? [])].filter(Boolean).join(" · ");
      throw new OnboardApiError(`${method} ${path} failed (${status}): ${why || text.slice(0, 300)}`, status);
    }
    if (opts.paged && env && Array.isArray(env.Data)) {
      return { total: (env as { TotalItems?: number }).TotalItems ?? env.Data.length, items: env.Data } as T;
    }
    if (env && typeof env === "object" && "Data" in env) return env.Data as T;
    return (env ?? text) as T;
  } finally {
    clearTimeout(timer);
  }
}

export function explainOnboardError(e: unknown): string {
  if (e instanceof OnboardAuthError) return `AUTH ERROR — ${e.message}`;
  if (e instanceof OnboardApiError) return e.message;
  if (e instanceof Error && e.name === "AbortError") return "The request timed out. Try again in a minute.";
  return e instanceof Error ? e.message : String(e);
}

/** Account server: setup and work tools for an agency, project tools for a brand. */
export function createAccountServer(session: OnboardSession): McpServer {
  const call = <T = unknown>(method: string, path: string, opts?: CallOptions) => agencyCall<T>(session, method, path, opts);
  const isAgency = session.kind === "agency";
  const server = new McpServer(
    { name: "edvido-account", version: "1.0.0" },
    { instructions: isAgency ? `${AGENCY_INSTRUCTIONS}\n\n${ONBOARD_INSTRUCTIONS}` : CLIENT_INSTRUCTIONS },
  );
  if (isAgency) {
    registerOnboardTools(server, session, call);
    registerAgencyTools(server, session, call);
  } else {
    registerClientTools(server, session, call);
  }
  return server;
}

export function createOnboardServer(session: OnboardSession): McpServer {
  const server = new McpServer({ name: "edvido-onboard", version: "1.1.0" }, { instructions: ONBOARD_INSTRUCTIONS });
  registerOnboardTools(server, session, (method, path, opts) => agencyCall(session, method, path, opts));
  return server;
}
