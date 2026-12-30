// Shared settings and helpers for calls to the Edvido API.

export const API_BASE = (process.env.EDVIDO_API_BASE ?? "https://api.edvido.com").replace(/\/$/, "");

/** Shared secret with the API for drafts and account connections. Empty = only the search tools work. */
export const SERVER_KEY = process.env.ONBOARD_SERVER_KEY ?? "";

export const USER_AGENT = "edvido-mcp/1.0";

/** Response envelope of the Edvido API. */
export type Envelope<T> = {
  Data?: T;
  StatusCode?: number;
  Message?: string;
  HasExceptionError?: boolean;
  IsSuccessful?: boolean;
  ValidationErrors?: string[];
};

/** Reads a response once: the raw text and, when it is JSON, the parsed body. */
export async function readJson<T>(res: Response): Promise<{ text: string; body: T | undefined }> {
  const text = await res.text();
  if (!text) return { text, body: undefined };
  try {
    return { text, body: JSON.parse(text) as T };
  } catch {
    return { text, body: undefined };
  }
}
