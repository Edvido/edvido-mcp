// Finds a category and a location from free text. Assistants write "seo", "sosyal medya ajansı", "New York";
// the API wants the exact slug. No uncertain match is made: it returns nothing and the caller answers with the valid list.
import { listCategories, type CategoryListResponse, type Site } from "./api.js";
import { LOCATION_ALIASES, SERVICE_CONCEPTS } from "./vocabulary.js";

export type Category = CategoryListResponse["categories"][number];

export const slugify = (s: string) =>
  s.replace(/[İI]/g, "i").toLowerCase().replace(/ı/g, "i").normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");


/** Matches at word start so "seo" is not found in "seoul"; the word end is open for Turkish suffixes (4+ letters). */
const mentions = (text: string, term: string) => {
  const t = slugify(term);
  const at = `-${text}-`;
  return at.includes(`-${t}-`) || (t.length >= 4 && at.includes(`-${t}`));
};

export function matchCategory(input: string, categories: Category[]): Category | undefined {
  const text = slugify(input);
  if (!text) return undefined;
  const exact = categories.find((c) => c.slug === text || slugify(c.name) === text);
  if (exact) return exact;

  // "Video şirketim için SEO ajansı": first the service next to the word "ajans/agency", then the earliest in the text, then the longest phrase.
  const hits = SERVICE_CONCEPTS.flatMap(({ terms, slugParts }) =>
    terms.filter((t) => mentions(text, t)).map((t) => {
      const term = slugify(t);
      const at = `-${text}-`.indexOf(`-${term}`);
      const wanted = new RegExp(`-${term}[a-z]*-(hizmet[a-z]*-|service[a-z]*-)?(ajans|agenc)`).test(`-${text}-`);
      return { wanted, at, len: term.length, slugParts };
    }),
  ).sort((a, b) => Number(b.wanted) - Number(a.wanted) || a.at - b.at || b.len - a.len);
  for (const { slugParts } of hits) {
    for (const part of slugParts) {
      const found = categories.find((c) => c.slug.startsWith(part)) ?? categories.find((c) => c.slug.includes(part));
      if (found) return found;
    }
  }
  return undefined;
}

const TTL = 60 * 60 * 1000;
const cached = new Map<Site, { at: number; value: Category[] }>();
export async function categoriesOf(site: Site): Promise<Category[]> {
  const hit = cached.get(site);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const value = (await listCategories(site)).categories;
  if (value.length) cached.set(site, { at: Date.now(), value });
  return value;
}

/** The Turkish sites have no country page; "Türkiye" means a search without a city. */
export function locationSlug(site: Site, city?: string): string | undefined {
  if (!city) return undefined;
  const s = slugify(city);
  if ((site === "edvido-tr" || site === "dijitalajanslar") && (s === "turkiye" || s === "turkey")) return undefined;
  return LOCATION_ALIASES[s] ?? (s || undefined);
}
