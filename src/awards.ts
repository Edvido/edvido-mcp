// Ödül tabloları (IT-1979). Kaynak: edvido.api v1/DaAward/list — sitelerdeki ödül sayfalarıyla aynı veri.
// Türkiye tablosu dijitalajanslar.com'da, diğerleri edvido.com'da.
import { getAgency, type Site } from "./api.js";
import { slugify } from "./match.js";

const API_BASE = (process.env.EDVIDO_API_BASE ?? "https://api.edvido.com").replace(/\/$/, "");

export const REGIONS = ["turkey", "us", "europe", "france", "uae"] as const;
export type Region = (typeof REGIONS)[number];

const TABLES: Record<Region, { key?: string; site: Site; page: string; program: (slug: string) => string }> = {
  turkey: {
    site: "dijitalajanslar",
    page: "https://www.dijitalajanslar.com/turkiye-odul-tablosu/",
    program: (s) => `https://www.dijitalajanslar.com/turkiye-odul-tablosu/${s}/`,
  },
  us: { key: "us", site: "edvido-global", page: "https://www.edvido.com/us-advertising-awards", program: (s) => `https://www.edvido.com/us-advertising-awards/${s}` },
  europe: { key: "europe", site: "edvido-global", page: "https://www.edvido.com/europe-advertising-awards", program: (s) => `https://www.edvido.com/europe-advertising-awards/${s}` },
  france: { key: "france", site: "edvido-global", page: "https://www.edvido.com/fr/prix-publicitaires-france", program: (s) => `https://www.edvido.com/fr/prix-publicitaires-france/${s}` },
  uae: { key: "uae", site: "edvido-global", page: "https://www.edvido.com/uae-advertising-awards", program: (s) => `https://www.edvido.com/uae-advertising-awards/${s}` },
};

interface Row {
  Year: number; Program: string; ProgramSlug: string; Section?: string; Category?: string; Grade?: string; GradeNorm?: string;
  WorkName?: string; Agency?: string; AgencySlug?: string; AgencyPath?: string; Brand?: string; Country?: string; SourceUrl?: string;
}
interface Option { Value: string; Label: string; Count: number }
interface ListData {
  Items: Row[]; Total: number; HasNextPage: boolean; LastUpdate?: string;
  Meta?: { Years: Option[]; Programs: Option[]; Grades: Option[]; Agencies: Option[]; Countries?: Option[] };
  Facets?: { Agencies: Record<string, number> };
}

async function list(region: Region, params: Record<string, unknown>): Promise<ListData> {
  const { key } = TABLES[region];
  const url = new URL(`${API_BASE}/v1/DaAward/list`);
  if (key) url.searchParams.set("Table", key);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "edvido-mcp/1.0",
      Channel: key ? "EDV.GlobalWeb" : "EDV.DA",
      Application: key ? "Edvido" : "DijitalAjanslar",
      "Accept-Language": key ? "en-US" : "tr-TR",
    },
    signal: AbortSignal.timeout(15000),
  });
  const body: any = await res.json().catch(() => undefined);
  if (!res.ok || !body?.Data) throw new Error(body?.Message ?? `awards API ${res.status}`);
  return body.Data;
}

const TTL = 60 * 60 * 1000;
const metas = new Map<Region, { at: number; value: Promise<NonNullable<ListData["Meta"]>> }>();
function meta(region: Region) {
  const hit = metas.get(region);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const value = list(region, { PageSize: 1, IncludeMeta: true }).then((d) => d.Meta!);
  metas.set(region, { at: Date.now(), value });
  value.catch(() => metas.delete(region));
  return value;
}

const GRADES: Record<string, string[]> = {
  "grand-prix": ["grand-prix", "buyuk-odul"], "buyuk-odul": ["buyuk-odul", "grand-prix"],
  gold: ["gold", "altin"], altin: ["altin", "gold"], silver: ["silver", "gumus"], gumus: ["gumus", "silver"],
  bronze: ["bronze", "bronz"], bronz: ["bronz", "bronze"], winner: ["winner"], shortlist: ["kisa-liste", "shortlist"], "kisa-liste": ["kisa-liste", "shortlist"],
};
const COUNTRIES: Record<string, string> = {
  uk: "gb", england: "gb", ingiltere: "gb", usa: "us", america: "us", uae: "ae", dubai: "ae", turkiye: "tr", turkey: "tr", ksa: "sa",
};
const SHORTLIST = ["kisa-liste", "shortlist"];

// Profil eşleşmesi: tabloda bağlı profil varsa o; yoksa yalnız slug VE ad birebir aynıysa. Benzer ada link verilmez.
const profiles = new Map<string, { at: number; value: Promise<string | undefined> }>();
function profileUrl(region: Region, slug: string, name: string, path?: string): Promise<string | undefined> {
  const { site } = TABLES[region];
  if (path) return Promise.resolve((site === "dijitalajanslar" ? "https://www.dijitalajanslar.com" : "https://www.edvido.com") + path);
  const key = `${site}:${slug}`;
  const hit = profiles.get(key);
  if (hit && Date.now() - hit.at < 6 * TTL) return hit.value;
  if (profiles.size > 5000) profiles.clear();
  const value = getAgency(site, slug)
    .then((a) => (slugify(a.name) === slugify(name) ? a.url : undefined))
    .catch(() => undefined);
  profiles.set(key, { at: Date.now(), value });
  return value;
}

export interface AwardSearch {
  region: Region; award?: string; year?: number; result?: string; agency?: string; brand?: string; country?: string;
  query?: string; include_shortlist?: boolean; page?: number; pageSize?: number;
}

export async function searchAwards(a: AwardSearch) {
  const table = TABLES[a.region];
  const m = await meta(a.region);
  const words: string[] = a.query ? [a.query] : [];
  const params: Record<string, unknown> = { Year: a.year };

  if (a.award) {
    const s = slugify(a.award);
    const exact = m.Programs.find((p) => p.Value === s || slugify(p.Label) === s);
    const near = m.Programs.filter((p) => s.split("-").every((w) => p.Value.includes(w)));
    if (exact) params.Program = exact.Value;
    else if (near.length === 1) params.Program = near[0].Value;
    else if (near.length > 1) words.push(a.award); // "effie" birden çok programı kapsıyor
    else return {
      total: 0, awards: [], region: a.region,
      note: `'${a.award}' is not in the ${a.region} table. Try another region or one of availableAwards.`,
      availableAwards: m.Programs.map((p) => p.Label),
    };
  }
  if (a.result) {
    const s = slugify(a.result);
    const grade = (GRADES[s] ?? [s]).find((g) => m.Grades.some((o) => o.Value === g));
    if (!grade) return { total: 0, awards: [], region: a.region, note: `Unknown result '${a.result}'.`, availableResults: m.Grades.map((g) => g.Label) };
    params.Grade = grade;
  }
  if (a.country) {
    const s = COUNTRIES[slugify(a.country)] ?? slugify(a.country);
    const country = m.Countries?.find((c) => c.Value === s || slugify(c.Label) === s);
    if (country) params.Country = country.Value;
    else if (m.Countries?.length) return { total: 0, awards: [], region: a.region, note: `No records for country '${a.country}' in this table.`, availableCountries: m.Countries.map((c) => c.Label) };
  }
  // Ajans adı farklı yazımlarla kayıtlı olabilir ("TBWA\\Istanbul", "TBWA Istanbul"); tam eşleşme yerine kelime araması.
  if (a.agency) words.push(a.agency);
  if (a.brand) words.push(a.brand);
  if (words.length) params.Search = words.join(" ");

  const page = a.page ?? 1;
  const pageSize = a.pageSize ?? 10;
  const shortGrade = m.Grades.find((g) => SHORTLIST.includes(g.Value))?.Value;
  // API'de "kısa liste hariç" yok. Kazananlar istenirken kısa liste kaydı sayılmasın diye ayrıca çekilir ve düşülür.
  const dropShort = !!shortGrade && !params.Grade && !a.include_shortlist;
  const [data, shorts] = await Promise.all([
    list(a.region, { ...params, PageIndex: dropShort ? 0 : page - 1, PageSize: dropShort ? 200 : pageSize, IncludeFacets: true }),
    dropShort ? list(a.region, { ...params, Grade: shortGrade, PageSize: 1, IncludeFacets: true }) : undefined,
  ]);

  let rows = data.Items;
  if (dropShort) {
    const need = page * pageSize;
    rows = rows.filter((r) => slugify(r.GradeNorm ?? "") !== shortGrade);
    for (let i = 1, more = data.HasNextPage; more && rows.length < need && i < 10; i++) {
      const next = await list(a.region, { ...params, PageIndex: i, PageSize: 200 });
      rows.push(...next.Items.filter((r) => slugify(r.GradeNorm ?? "") !== shortGrade));
      more = next.HasNextPage;
    }
    rows = rows.slice(need - pageSize, need);
  }

  const names = new Map(m.Agencies.map((o) => [o.Value, o.Label]));
  const paths = new Map(data.Items.filter((r) => r.AgencySlug && r.AgencyPath).map((r) => [r.AgencySlug!, r.AgencyPath!]));
  const top = Object.entries(data.Facets?.Agencies ?? {})
    .map(([slug, n]) => ({ slug, count: n - (shorts?.Facets?.Agencies?.[slug] ?? 0) }))
    .filter((t) => t.count > 0)
    .sort((x, y) => y.count - x.count || x.slug.localeCompare(y.slug))
    .slice(0, 10);

  const wanted = new Map<string, string>();
  for (const t of top) wanted.set(t.slug, names.get(t.slug) ?? t.slug);
  for (const r of rows) if (r.AgencySlug && r.Agency) wanted.set(r.AgencySlug, r.Agency);
  const links = new Map(
    await Promise.all([...wanted].slice(0, 20).map(async ([slug, name]) => [slug, await profileUrl(a.region, slug, name, paths.get(slug))] as const)),
  );

  return {
    region: a.region,
    total: data.Total - (shorts?.Total ?? 0),
    page,
    shortlistIncluded: !dropShort,
    topAgencies: top.map((t) => ({ agency: names.get(t.slug) ?? t.slug, awards: t.count, profileUrl: links.get(t.slug) })),
    awards: rows.map((r) => ({
      year: r.Year, award: r.Program, category: [r.Section, r.Category].filter(Boolean).join(" / ") || undefined,
      result: r.Grade && r.GradeNorm && r.Grade !== r.GradeNorm ? `${r.GradeNorm} (${r.Grade})` : r.GradeNorm ?? r.Grade,
      work: r.WorkName, agency: r.Agency, agencyProfileUrl: r.AgencySlug ? links.get(r.AgencySlug) : undefined,
      brand: r.Brand, country: r.Country, source: r.SourceUrl,
    })),
    sourcePage: params.Program ? table.program(String(params.Program)) : table.page,
    lastUpdate: data.LastUpdate,
    note: data.Total
      ? "Counts are records in this table, not a complete list of every award. Share sourcePage with the user."
      : "No record matched. Loosen the filters or try another region.",
  };
}
