// Serbest metinden kategori ve konum bulma (IT-1978). Asistanlar "seo", "sosyal medya ajansı", "New York" yazıyor;
// API ise birebir slug istiyor. Emin olunmayan eşleşme yapılmaz: boş döner, çağıran geçerli listeyi verir.
import { listCategories, type CategoryListResponse, type Site } from "./api.js";

export type Category = CategoryListResponse["categories"][number];

export const slugify = (s: string) =>
  s.replace(/[İI]/g, "i").toLowerCase().replace(/ı/g, "i").normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** Her satır bir hizmet: ilk liste kullanıcının sözleri, ikinci liste kategori slug'ında aranan parçalar (öncelik sırasıyla). */
const CONCEPTS: Array<[string[], string[]]> = [
  [["seo", "search engine optimization", "arama motoru"], ["seo"]],
  [["geo", "generative engine", "ai search", "llm seo"], ["geo-ajans", "seo"]],
  [["social media", "sosyal medya", "smm"], ["sosyal-medya-ajans", "social-media"]],
  [["instagram reklam", "instagram ads"], ["instagram", "sosyal-medya", "social-media"]],
  [["linkedin"], ["linkedin", "sosyal-medya", "social-media"]],
  [["youtube"], ["youtube-kanal", "youtube", "video"]],
  [["google ads", "adwords", "ppc", "sem", "performance", "performans", "paid media", "meta ads"], ["performans", "performance"]],
  [["web design", "web tasarim", "website", "web sitesi", "web site"], ["web-tasarim", "web-design"]],
  [["web development", "web gelistirme"], ["web-development", "web-tasarim", "yazilim"]],
  [["software", "yazilim", "saas"], ["yazilim", "software"]],
  [["mobile app", "mobil uygulama", "app development", "ios", "android"], ["mobil-uygulama", "mobile-app"]],
  [["e commerce", "ecommerce", "e ticaret", "eticaret", "shopify"], ["e-ticaret", "ecommerce"]],
  [["branding", "brand identity", "marka olusturma", "marka kimligi", "rebranding"], ["marka-olusturma", "branding"]],
  [["logo"], ["logo", "grafik", "graphic", "branding"]],
  [["graphic design", "grafik tasarim"], ["grafik", "graphic"]],
  [["ux", "ui", "user experience", "product design"], ["ux-ui"]],
  [["public relations", "pr", "halkla iliskiler"], ["pr-ajans", "pr-agencies"]],
  [["influencer"], ["influencer"]],
  [["content marketing", "icerik", "content"], ["icerik", "content", "kreatif"]],
  [["video production", "video produksiyon", "video", "tanitim filmi", "reklam filmi", "prodüksiyon", "produksiyon"], ["video-produksiyon", "video-production", "produksiyon-sirketi"]],
  [["animation", "animasyon", "motion graphics"], ["animasyon", "animation"]],
  [["photography", "photo", "fotograf"], ["fotograf", "photograph"]],
  [["event", "etkinlik", "organizasyon"], ["etkinlik", "event"]],
  [["media planning", "medya planlama", "media buying", "medya satin alma"], ["medya-planlama", "media-planning"]],
  [["growth"], ["growth", "performans"]],
  [["artificial intelligence", "yapay zeka", "ai", "chatbot"], ["yapay-zeka", "artificial-intelligence"]],
  [["augmented reality", "artirilmis gerceklik", "arttirilmis gerceklik"], ["gerceklik-ar", "augmented"]],
  [["virtual reality", "sanal gerceklik", "vr"], ["sanal-gerceklik", "virtual-reality"]],
  [["creative", "kreatif", "advertising", "reklam"], ["reklam-ajansi", "kreatif", "dijital-reklam", "digital-marketing"]],
  [["digital marketing", "dijital pazarlama", "dijital ajans", "digital agency", "full service", "tam hizmet"],
    ["dijital-pazarlama", "dijital-ajanslar", "digital-marketing", "dijital-reklam"]],
  [["packaging", "ambalaj"], ["ambalaj", "grafik", "graphic"]],
  [["marketplace", "pazaryeri", "trendyol", "amazon"], ["pazaryeri", "e-ticaret", "ecommerce"]],
];

/** "seo" "seoul" içinde sayılmasın diye kelime başı aranır; Türkçe ekler için kelime sonu serbest (4+ harf). */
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

  // "Video şirketim için SEO ajansı": önce "ajans/agency" kelimesine bitişik hizmet, sonra metinde önce geçen, sonra uzun ifade.
  const hits = CONCEPTS.flatMap(([terms, parts]) =>
    terms.filter((t) => mentions(text, t)).map((t) => {
      const term = slugify(t);
      const at = `-${text}-`.indexOf(`-${term}`);
      const wanted = new RegExp(`-${term}[a-z]*-(hizmet[a-z]*-|service[a-z]*-)?(ajans|agenc)`).test(`-${text}-`);
      return { wanted, at, len: term.length, parts };
    }),
  ).sort((a, b) => Number(b.wanted) - Number(a.wanted) || a.at - b.at || b.len - a.len);
  for (const { parts } of hits) {
    for (const part of parts) {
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

const LOCATIONS: Record<string, string> = {
  "united-states": "usa", us: "usa", america: "usa", amerika: "usa", "united-kingdom": "uk", england: "uk", ingiltere: "uk",
  turkiye: "turkey", nyc: "new-york", "new-york-city": "new-york", londra: "london",
};
/** Türkiye sitelerinde ülke sayfası yok; "Türkiye" yazılırsa şehirsiz arama yapılır. */
export function locationSlug(site: Site, city?: string): string | undefined {
  if (!city) return undefined;
  const s = slugify(city);
  if ((site === "edvido-tr" || site === "dijitalajanslar") && (s === "turkiye" || s === "turkey")) return undefined;
  return LOCATIONS[s] ?? (s || undefined);
}
