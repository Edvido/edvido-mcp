// Vocabulary used to understand free text: the words people use for a service and the common aliases of places.
// Keys and terms are compared after slugify(), so they are written without diacritics.

export interface ServiceConcept {
  /** Words and phrases users write. */
  terms: string[];
  /** Parts looked for in category slugs, in priority order. */
  slugParts: string[];
}

export const SERVICE_CONCEPTS: ServiceConcept[] = [
  { terms: ["seo", "search engine optimization", "arama motoru"], slugParts: ["seo"] },
  { terms: ["geo", "generative engine", "ai search", "llm seo"], slugParts: ["geo-ajans", "seo"] },
  { terms: ["social media", "sosyal medya", "smm"], slugParts: ["sosyal-medya-ajans", "social-media"] },
  { terms: ["instagram reklam", "instagram ads"], slugParts: ["instagram", "sosyal-medya", "social-media"] },
  { terms: ["linkedin"], slugParts: ["linkedin", "sosyal-medya", "social-media"] },
  { terms: ["youtube"], slugParts: ["youtube-kanal", "youtube", "video"] },
  { terms: ["google ads", "adwords", "ppc", "sem", "performance", "performans", "paid media", "meta ads"], slugParts: ["performans", "performance"] },
  { terms: ["web design", "web tasarim", "website", "web sitesi", "web site"], slugParts: ["web-tasarim", "web-design"] },
  { terms: ["web development", "web gelistirme"], slugParts: ["web-development", "web-tasarim", "yazilim"] },
  { terms: ["software", "yazilim", "saas"], slugParts: ["yazilim", "software"] },
  { terms: ["mobile app", "mobil uygulama", "app development", "ios", "android"], slugParts: ["mobil-uygulama", "mobile-app"] },
  { terms: ["e commerce", "ecommerce", "e ticaret", "eticaret", "shopify"], slugParts: ["e-ticaret", "ecommerce"] },
  { terms: ["branding", "brand identity", "marka olusturma", "marka kimligi", "rebranding"], slugParts: ["marka-olusturma", "branding"] },
  { terms: ["logo"], slugParts: ["logo", "grafik", "graphic", "branding"] },
  { terms: ["graphic design", "grafik tasarim"], slugParts: ["grafik", "graphic"] },
  { terms: ["ux", "ui", "user experience", "product design"], slugParts: ["ux-ui"] },
  { terms: ["public relations", "pr", "halkla iliskiler"], slugParts: ["pr-ajans", "pr-agencies"] },
  { terms: ["influencer"], slugParts: ["influencer"] },
  { terms: ["content marketing", "icerik", "content"], slugParts: ["icerik", "content", "kreatif"] },
  { terms: ["video production", "video produksiyon", "video", "tanitim filmi", "reklam filmi", "prodüksiyon", "produksiyon"], slugParts: ["video-produksiyon", "video-production", "produksiyon-sirketi"] },
  { terms: ["animation", "animasyon", "motion graphics"], slugParts: ["animasyon", "animation"] },
  { terms: ["photography", "photo", "fotograf"], slugParts: ["fotograf", "photograph"] },
  { terms: ["event", "etkinlik", "organizasyon"], slugParts: ["etkinlik", "event"] },
  { terms: ["media planning", "medya planlama", "media buying", "medya satin alma"], slugParts: ["medya-planlama", "media-planning"] },
  { terms: ["growth"], slugParts: ["growth", "performans"] },
  { terms: ["artificial intelligence", "yapay zeka", "ai", "chatbot"], slugParts: ["yapay-zeka", "artificial-intelligence"] },
  { terms: ["augmented reality", "artirilmis gerceklik", "arttirilmis gerceklik"], slugParts: ["gerceklik-ar", "augmented"] },
  { terms: ["virtual reality", "sanal gerceklik", "vr"], slugParts: ["sanal-gerceklik", "virtual-reality"] },
  { terms: ["creative", "kreatif", "advertising", "reklam"], slugParts: ["reklam-ajansi", "kreatif", "dijital-reklam", "digital-marketing"] },
  { terms: ["digital marketing", "dijital pazarlama", "dijital ajans", "digital agency", "full service", "tam hizmet"], slugParts: ["dijital-pazarlama", "dijital-ajanslar", "digital-marketing", "dijital-reklam"] },
  { terms: ["packaging", "ambalaj"], slugParts: ["ambalaj", "grafik", "graphic"] },
  { terms: ["marketplace", "pazaryeri", "trendyol", "amazon"], slugParts: ["pazaryeri", "e-ticaret", "ecommerce"] },
];

/** Place names people write → the slug the sites use. */
export const LOCATION_ALIASES: Record<string, string> = {
  "united-states": "usa", us: "usa", america: "usa", amerika: "usa", "united-kingdom": "uk", england: "uk", ingiltere: "uk",
  turkiye: "turkey", nyc: "new-york", "new-york-city": "new-york", londra: "london",
};
