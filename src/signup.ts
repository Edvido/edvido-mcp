// IT-1912: hesabı olmayan ajans / marka için kayıt taslağı. Araç hesap AÇMAZ; API tek kullanımlık, 7 günlük
// link döner, kişi linkte bilgileri kontrol eder ve telefonunu doğrular.
import { ApiError, type Site } from "./api.js";

const API_BASE = (process.env.EDVIDO_API_BASE ?? "https://api.edvido.com").replace(/\/$/, "");

const SITE_HEADERS: Record<Site, { channel: string; language: string; country?: string }> = {
  "edvido-tr": { channel: "EDV.Web", language: "tr-TR" },
  "edvido-global": { channel: "EDV.GlobalWeb", language: "en-US" },
  "edvido-ae": { channel: "EDV.GlobalWeb", language: "en-US", country: "AE" },
  dijitalajanslar: { channel: "EDV.DA", language: "tr-TR" },
};

export async function createSignupDraft(
  site: Site,
  draftType: "agency" | "client",
  payload: Record<string, unknown>,
  clientIp: string,
): Promise<{ url: string; expiresAt: string }> {
  const h = SITE_HEADERS[site];
  const res = await fetch(`${API_BASE}/v1/McpSignup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "Accept-Language": h.language,
      Channel: h.channel,
      "X-Mcp-Server-Key": process.env.ONBOARD_SERVER_KEY ?? "",
      "X-Mcp-Client-Ip": clientIp,
      "User-Agent": "edvido-mcp/1.0",
    },
    body: JSON.stringify({ DraftType: draftType, Payload: { ...payload, CountryIso2: payload.CountryIso2 ?? h.country } }),
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let body: any;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  if (!res.ok || !body?.Data?.Url) {
    const status = body?.StatusCode >= 400 ? body.StatusCode : res.status;
    throw new ApiError("signup draft failed", status, { message: body?.Message ?? "Could not prepare the link. Try again later." });
  }
  return { url: body.Data.Url, expiresAt: body.Data.ExpiryDate };
}

/**
 * IT-1980: DAX'a basın bülteni tarzı haber gönderimi. Link ve hesap yok: haber doğrudan editör taslağı olur,
 * yayın kararı editörde. Kimlik doğrulanmaz; sınırlar (IP, e-posta, yineleme) API'de.
 */
export async function submitNews(payload: Record<string, unknown>, clientIp: string): Promise<{ reference: string }> {
  const h = SITE_HEADERS.dijitalajanslar;
  const res = await fetch(`${API_BASE}/v1/McpSignup/news`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "Accept-Language": h.language,
      Channel: h.channel,
      "X-Mcp-Server-Key": process.env.ONBOARD_SERVER_KEY ?? "",
      "X-Mcp-Client-Ip": clientIp,
      "User-Agent": "edvido-mcp/1.0",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let body: any;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  if (!res.ok || !body?.Data?.Reference) {
    const status = body?.StatusCode >= 400 ? body.StatusCode : res.status;
    throw new ApiError("news submission failed", status, { message: body?.Message ?? "The news could not be submitted. Try again later." });
  }
  return { reference: body.Data.Reference };
}
