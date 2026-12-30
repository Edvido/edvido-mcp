// edvido public Agency Search API istemcisi.
// Backend: Edvido.API/Controllers/Public/PublicAgencyController.cs
// Site ayrımı path'te: /public/v1/{site}/...

export const SITES = ["edvido-tr", "edvido-global", "edvido-ae", "dijitalajanslar"] as const;
export type Site = (typeof SITES)[number];

export const SITE_DESCRIPTIONS: Record<Site, string> = {
  "edvido-tr": "edvido.com/tr — Turkish market, Turkish category slugs and responses",
  "edvido-global": "edvido.com — global/English market",
  "edvido-ae": "edvido.ae — UAE market, English",
  dijitalajanslar: "dijitalajanslar.com — Turkey's largest agency directory, Turkish",
};

const API_ROOT = process.env.EDVIDO_API_ROOT ?? "https://api.edvido.com/public/v1";
const TIMEOUT_MS = Number(process.env.EDVIDO_API_TIMEOUT_MS ?? 15000);

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(site: Site, path: string, params: Record<string, unknown> = {}): Promise<T> {
  const url = new URL(`${API_ROOT}/${site}${path}`);

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    url.searchParams.set(key, String(value));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "edvido-mcp/1.0",
      },
      signal: controller.signal,
    });

    const text = await response.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // JSON değilse ham metni taşı — hata mesajında görünsün.
    }

    if (!response.ok) {
      // 400/404 gövdeleri aksiyon alınabilir (availableCategories vb.);
      // olduğu gibi yukarı taşıyoruz ki model kendini düzeltebilsin.
      throw new ApiError(`edvido API ${response.status}`, response.status, body);
    }

    return body as T;
  } finally {
    clearTimeout(timer);
  }
}

export interface Agency {
  name: string;
  slug: string;
  url: string;
  edvidoUrl?: string;
  shortDescription?: string;
  city?: string;
  country?: string;
  rating?: number;
  reviewCount?: number;
  ratingSource?: string;
  services?: string[];
  employeeRange?: string;
  experienceYears?: number;
  workMode?: string;
  verified?: boolean;
  listingOnly?: boolean;
  /** Ajansın profiline girdiği ödüller (listede en yeni 5). */
  awards?: Array<{ name: string; category?: string; year?: number | null; logo?: string; url?: string }>;
  awardCount?: number;
  /** Ödül tablolarındaki kayıtlar. */
  awardRecords?: { count: number; latestYear: number; recent?: Array<Record<string, unknown>> } | null;
}

export interface AgencyDetail extends Agency {
  description?: string;
  website?: string;
  sectors?: string[];
  portfolioHighlights?: Array<{ title?: string; client?: string; result?: string }>;
  contactUrl?: string;
}

export interface AgencyListResponse {
  agencies: Agency[];
  total: number;
  page: number;
  totalPages: number;
  category?: string;
  city?: string;
  note?: string;
  availableCities?: string[];
  cta?: string;
}

export interface CategoryListResponse {
  categories: Array<{ name: string; slug: string; url: string }>;
  total: number;
}

export interface AgencyComparisonRating {
  source: string;
  rating?: number;
  reviewCount?: number;
  url?: string;
}

export interface AgencyComparisonItem extends AgencyDetail {
  logo?: string;
  ratings?: AgencyComparisonRating[];
  portfolioCount?: number;
  budgetSize?: string;
  member?: boolean;
  /** Date the agency joined Edvido (members only) — not the founding date. */
  memberSince?: string | null;
  minimumBudget?: number | null;
  currency?: string | null;
  servicePrices?: Array<{ name: string; minPrice: number; currency?: string }>;
  /** minPrice/maxPrice null = price on request. */
  packages?: Array<{
    title: string;
    category?: string;
    priceType?: "monthly" | "one_pay" | string;
    minPrice?: number | null;
    maxPrice?: number | null;
  }>;
  packageCount?: number;
  teamSize?: number;
  team?: Array<{ name: string; title?: string; image?: string; linkedInUrl?: string }>;
  clientCount?: number;
  clients?: Array<{ name: string; logo?: string }>;
  portfolio?: Array<{
    title: string;
    client?: string;
    clientLogo?: string;
    image?: string;
    category?: string;
    sector?: string;
    year?: number | null;
    result?: string;
  }>;
  reviews?: Array<{ author?: string; position?: string; company?: string; rating: number; comment: string; date?: string }>;
}

export interface AgencyComparisonAiSummary {
  summary?: string;
  bestFor?: Array<{ slug: string; text: string }>;
  keyDifferences?: string[];
  questionsToAsk?: string[];
  language?: string;
  generatedAt?: string;
}

export interface AgencyComparisonResponse {
  slugs: string[];
  url: string;
  agencies: AgencyComparisonItem[];
  highlights?: {
    sharedServices?: string[];
    uniqueServices?: Record<string, string[]>;
    highestRated?: string | null;
    mostExperienced?: string | null;
    largestTeam?: string | null;
    mostPortfolio?: string | null;
    mostReviews?: string | null;
    mostClients?: string | null;
    mostAwards?: string | null;
  };
  aiSummary?: AgencyComparisonAiSummary | null;
  cta?: string;
}

export function searchAgencies(
  site: Site,
  params: { category: string; city?: string; budget?: number; page?: number; pageSize?: number },
): Promise<AgencyListResponse> {
  return request<AgencyListResponse>(site, "/agencies", params);
}

export function getAgency(site: Site, slug: string): Promise<AgencyDetail> {
  return request<AgencyDetail>(site, `/agencies/${encodeURIComponent(slug)}`);
}

export function listCategories(site: Site): Promise<CategoryListResponse> {
  return request<CategoryListResponse>(site, "/categories");
}

export function compareAgencies(site: Site, slugs: string[]): Promise<AgencyComparisonResponse> {
  return request<AgencyComparisonResponse>(site, "/compare", { slugs: slugs.join(",") });
}
