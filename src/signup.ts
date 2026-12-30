// Drafts created through the API for people without an account. The tools do NOT create an account or publish anything.
import { ApiError, type Site } from "./api.js";
import { API_BASE, SERVER_KEY, USER_AGENT, readJson, type Envelope } from "./http.js";

const SITE_HEADERS: Record<Site, { channel: string; language: string; country?: string }> = {
  "edvido-tr": { channel: "EDV.Web", language: "tr-TR" },
  "edvido-global": { channel: "EDV.GlobalWeb", language: "en-US" },
  "edvido-ae": { channel: "EDV.GlobalWeb", language: "en-US", country: "AE" },
  dijitalajanslar: { channel: "EDV.DA", language: "tr-TR" },
};

/** POST to a draft endpoint with the server key and the end user's IP (the API applies its limits per person). */
async function postDraft<T>(
  site: Site,
  path: string,
  body: unknown,
  clientIp: string,
  complete: (data: T) => boolean,
  failure: { error: string; message: string },
): Promise<T> {
  const h = SITE_HEADERS[site];
  const res = await fetch(`${API_BASE}/${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "Accept-Language": h.language,
      Channel: h.channel,
      "X-Mcp-Server-Key": SERVER_KEY,
      "X-Mcp-Client-Ip": clientIp,
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const { body: env } = await readJson<Envelope<T>>(res);
  if (!res.ok || !env?.Data || !complete(env.Data)) {
    const status = env?.StatusCode && env.StatusCode >= 400 ? env.StatusCode : res.status;
    throw new ApiError(failure.error, status, { message: env?.Message ?? failure.message });
  }
  return env.Data;
}

/**
 * Signup draft for an agency or a brand. The API returns a single-use link valid for 7 days,
 * where the user checks the details and verifies their phone.
 */
export async function createSignupDraft(
  site: Site,
  draftType: "agency" | "client",
  payload: Record<string, unknown>,
  clientIp: string,
): Promise<{ url: string; expiresAt: string }> {
  const data = await postDraft<{ Url: string; ExpiryDate: string }>(
    site,
    "v1/McpSignup",
    { DraftType: draftType, Payload: { ...payload, CountryIso2: payload.CountryIso2 ?? SITE_HEADERS[site].country } },
    clientIp,
    (d) => !!d.Url,
    { error: "signup draft failed", message: "Could not prepare the link. Try again later." },
  );
  return { url: data.Url, expiresAt: data.ExpiryDate };
}

/**
 * News submission to DAX in press release style. No link and no account: the news becomes an editor draft directly,
 * editors decide on publication. Identity is not verified; limits (IP, e-mail, repeats) are enforced by the API.
 */
export async function submitNews(payload: Record<string, unknown>, clientIp: string): Promise<{ reference: string }> {
  const data = await postDraft<{ Reference: string }>(
    "dijitalajanslar",
    "v1/McpSignup/news",
    payload,
    clientIp,
    (d) => !!d.Reference,
    { error: "news submission failed", message: "The news could not be submitted. Try again later." },
  );
  return { reference: data.Reference };
}
