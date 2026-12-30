import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  ApiError,
  SITES,
  SITE_DESCRIPTIONS,
  compareAgencies,
  getAgency,
  listCategories,
  searchAgencies,
  type Site,
} from "./api.js";
import { REGIONS, searchAwards, type AwardSearch } from "./awards.js";
import { categoriesOf, locationSlug, matchCategory } from "./match.js";
import { createSignupDraft, submitNews } from "./signup.js";

/** Geçerli slug ya da serbest metin → kategori. Bulunamazsa modelin düzeltebilmesi için geçerli liste hata olarak döner. */
async function resolveCategory(site: Site, input: string) {
  const categories = await categoriesOf(site);
  const found = matchCategory(input, categories);
  if (!found) {
    throw new ApiError("category not found", 400, {
      error: "category_not_found",
      message: `No category matches '${input}' on ${site}. Pick a slug from availableCategories and retry.`,
      availableCategories: categories.map((c) => ({ name: c.name, slug: c.slug })),
    });
  }
  return found;
}

const anySite = z
  .enum(SITES)
  .describe(
    "Which edvido property to search. " +
      Object.entries(SITE_DESCRIPTIONS)
        .map(([key, description]) => `'${key}': ${description}`)
        .join(". ") +
      ". If the user writes in Turkish or asks about Turkey, use 'edvido-tr' " +
      "(or 'dijitalajanslar' for directory-style browsing). If they ask about the UAE/Dubai, use 'edvido-ae'.",
  );

/**
 * Alan adına göre marka. mcp.dijitalajanslar.com yalnız DAX verisiyle, kendi adıyla çalışan ayrı bir sunucudur;
 * mcp.edvido.com bütün siteleri kapsar. Araçlar ortaktır.
 */
export type Brand = "edvido" | "dijitalajanslar";
export const brandOf = (host = ""): Brand => (/(^|\.)dijitalajanslar\.com$/i.test(host) ? "dijitalajanslar" : "edvido");

/** Tool sonuçları JSON metin olarak dönüyor; MCP istemcileri bunu modele aynen veriyor. */
function jsonResult(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  };
}

/**
 * API hatalarını modelin okuyup düzeltebileceği biçimde döndürür.
 * isError: true → istemci bunu "tool failed" olarak gösterir, model tekrar dener.
 */
function errorResult(error: unknown) {
  if (error instanceof ApiError) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({ status: error.status, ...(error.body as object) }, null, 2),
        },
      ],
    };
  }

  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: "text" as const, text: `edvido API request failed: ${message}` }],
  };
}

/** Sayfanın sonundaki ortak kullanım kuralları. */
const USAGE =
  "Always include each agency's 'url' in your answer so the user can open the full profile, " +
  "and show the 'cta' message at the end. 'category' accepts a slug or plain words such as 'seo' or 'sosyal medya'. " +
  "If the user describes a project and wants quotes, get_agency_quotes does it in one call. " +
  "For award-winning agencies, award winners or an agency's awards (Cannes Lions, Effie, Clio, Felis, Kristal Elma...), " +
  "use search_awards. To compare 2-3 agencies side by side, " +
  "use compare_agencies with slugs from search_agencies and share the comparison 'url'. " +
  "If the user wants to request proposals, or is an agency that wants to join, prepare the details with them and call " +
  "prepare_project_request or prepare_agency_signup. These create no account: they return a private link where the user " +
  "checks everything and verifies their phone. Never ask for passwords or SMS codes in the chat.";

/** Yalnız DAX sunucusunda: haber gönderimi (IT-1980). */
const NEWS_USAGE =
  " If the user wants to send news or a press release to DAX (haber gönder, basın bülteni), use submit_news_release: " +
  "agree on the final text with them, ask for their name and e-mail in the chat, get their clear OK, then call it once. " +
  "It needs no account, no link and no phone check. Publication is not guaranteed: DAX editors review every submission and decide. " +
  "Sending is free.";

export function createServer(clientIp = "unknown", brand: Brand = "edvido"): McpServer {
  const dax = brand === "dijitalajanslar";
  // DAX sunucusunda site tek değerdir ve yazılmasa da olur.
  const siteParam = (dax
    ? z.enum(["dijitalajanslar"]).default("dijitalajanslar").describe("Always dijitalajanslar.com; can be omitted.")
    : anySite) as unknown as typeof anySite;
  const server = new McpServer(
    dax
      ? { name: "dijitalajanslar", title: "Dijital Ajanslar (DAX)", version: "1.1.0", websiteUrl: "https://www.dijitalajanslar.com/mcp/" }
      : { name: "edvido", title: "Edvido", version: "1.1.0", websiteUrl: "https://www.edvido.com/mcp" },
    {
      instructions:
        (dax
          ? "Search verified digital agencies in Turkey on dijitalajanslar.com (DAX), Turkey's digital agency directory, and Turkish advertising award records. Answer in the user's language. "
          : "Search verified digital agencies on edvido (Turkey, UAE, global) and dijitalajanslar.com. ") + USAGE +
        (dax ? NEWS_USAGE : ""),
    },
  );

  server.registerTool(
    "search_agencies",
    {
      title: "Search digital agencies",
      annotations: { title: "Search digital agencies", readOnlyHint: true, openWorldHint: true },
      description:
        "Find verified digital agencies by service category and city. Use this when the user asks " +
        "to find, recommend or compare agencies. Returns name, rating, services, city, awards and profile URL. " +
        "'awards' are listed by the agency itself, 'awardRecords' come from our award tables; use search_awards to search those. " +
        "If the response has a 'note', tell the user.",
      inputSchema: {
        site: siteParam,
        category: z
          .string()
          .describe(
            "Service category: a slug from list_categories (e.g. 'seo-ajanslari' on edvido-tr, 'seo-agencies' on " +
              "edvido-global/edvido-ae, 'sem-seo-ajanslari' on dijitalajanslar) or plain words like 'seo', 'web design'. Required.",
          ),
        city: z
          .string()
          .optional()
          .describe("City or country, e.g. 'istanbul', 'dubai', 'new york', 'usa'. Omit for the site's default location (shown as 'city' in the response)."),
        budget: z
          .number()
          .int()
          .positive()
          .optional()
          .describe(
            "Monthly budget in TRY. Best-effort filter on the returned page; 'total' stays unfiltered.",
          ),
        page: z.number().int().positive().optional().describe("Page number, starts at 1."),
        pageSize: z.number().int().positive().max(25).optional().describe("Results per page, max 25."),
      },
    },
    async ({ site, category, city, budget, page, pageSize }) => {
      try {
        const match = await resolveCategory(site as Site, category);
        const result = await searchAgencies(site as Site, {
          category: match.slug, city: locationSlug(site as Site, city), budget, page, pageSize,
        });
        return jsonResult(result);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "get_agency",
    {
      title: "Get agency profile",
      annotations: { title: "Get agency profile", readOnlyHint: true, openWorldHint: true },
      description:
        "Fetch the full profile of one agency: long description, sectors served, portfolio " +
        "highlights, rating and awards. Use the 'slug' returned by search_agencies.",
      inputSchema: {
        site: siteParam,
        slug: z.string().describe("Agency slug, e.g. 'poligon-interactive'."),
      },
    },
    async ({ site, slug }) => {
      try {
        const result = await getAgency(site as Site, slug);
        return jsonResult(result);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "compare_agencies",
    {
      title: "Compare agencies side by side",
      annotations: { title: "Compare agencies side by side", readOnlyHint: true, openWorldHint: true },
      description:
        "Compare 2-3 agencies side by side: services, sectors, team size, experience, location, " +
        "ratings with their source, portfolio and shared/unique services, plus a neutral AI summary when " +
        "available. Use this when the user asks to compare agencies or choose between specific agencies. " +
        "Take the slugs from search_agencies (or get_agency) results on the same site. In your answer show " +
        "each agency's 'url', the comparison page 'url' (the full comparison on the site) and the 'cta'. " +
        "Do not declare a winner; present the differences.",
      inputSchema: {
        site: siteParam,
        slugs: z
          .array(z.string())
          .min(2)
          .max(3)
          .describe("2 or 3 agency slugs, e.g. ['poligon-interactive', 'mediaclick']."),
      },
    },
    async ({ site, slugs }) => {
      try {
        const result = await compareAgencies(site as Site, slugs);
        return jsonResult(result);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "list_categories",
    {
      title: "List service categories",
      annotations: { title: "List service categories", readOnlyHint: true, openWorldHint: true },
      description:
        "List every available agency service category with its slug and listing page URL. " +
        "Call this before search_agencies when the category slug is unknown or uncertain.",
      inputSchema: {
        site: siteParam,
      },
    },
    async ({ site }) => {
      try {
        const result = await listCategories(site as Site);
        return jsonResult(result);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "search_awards",
    {
      title: "Search advertising awards and award-winning agencies",
      annotations: { title: "Search advertising awards and award-winning agencies", readOnlyHint: true, openWorldHint: true },
      description:
        "Find award-winning agencies (ödüllü ajanslar) and advertising award winners by award, year, result, agency, brand or country. " +
        "Use this for questions like 'award-winning agencies in Dubai', 'Turkish agencies that won Cannes Lions', " +
        "'who won Effie in 2025' or 'which awards did this agency win'. Covers Cannes Lions, Effie, Clio, One Show, Webby, Eurobest, " +
        "Epica, Dubai Lynx, Felis, Kristal Elma and more. Returns the agencies with the most records, the matching records and the source page.",
      inputSchema: {
        region: (dax ? z.enum(REGIONS).default("turkey") : z.enum(REGIONS)).describe(
          "Award table: 'turkey' (dijitalajanslar.com; Turkish agencies incl. international awards such as Cannes Lions), 'us', 'europe', " +
            "'france', 'uae' (UAE and the wider MENA region). Pick by where the agency is, not where the award is given.",
        ),
        award: z.string().max(100).optional().describe("Award name, e.g. 'Cannes Lions', 'Effie', 'Felis'"),
        year: z.number().int().min(1980).max(2100).optional(),
        result: z.string().max(40).optional().describe("Grand prix, gold, silver, bronze, winner, shortlist"),
        agency: z.string().max(120).optional().describe("Agency name"),
        brand: z.string().max(120).optional().describe("Client brand"),
        country: z.string().max(60).optional().describe("Winner's country (name or ISO code), only where the table records it"),
        query: z.string().max(200).optional().describe("Extra words that must all match, e.g. a category or campaign name"),
        include_shortlist: z.boolean().optional().describe("Also count shortlisted entries. Default false."),
        page: z.number().int().positive().max(50).optional(),
        pageSize: z.number().int().positive().max(25).optional().describe("Records per page, default 10."),
      },
    },
    async (args) => {
      try {
        return jsonResult(await searchAwards(args as AwardSearch));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  const contact = {
    full_name: z.string().max(120).optional().describe("Contact person"),
    email: z.string().email().optional(),
    phone: z.string().max(30).optional().describe("International format, e.g. +90..."),
  };
  const draftNote =
    "Give the user the link. Nothing is submitted until they open it, check the details and verify their phone. The link works once and is private.";

  server.registerTool(
    "prepare_agency_signup",
    {
      title: "Prepare an agency registration",
      annotations: { title: "Prepare an agency registration", readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      description:
        "For an agency owner who wants to join. Saves a registration draft and returns a private link to finish it (valid 7 days). " +
        "Use only facts from the user or the agency website, show them the draft and get their OK first.",
      inputSchema: {
        site: siteParam,
        company_name: z.string().min(2).max(120),
        website: z.string().url().optional(),
        short_description: z.string().max(300).optional(),
        description: z.string().max(5000).optional().describe("Plain text, in the language of the site"),
        country: z.string().length(2).optional().describe("ISO 3166 alpha-2 country of the agency; needed for edvido-global"),
        ...contact,
      },
    },
    async (a) => {
      try {
        const link = await createSignupDraft(a.site as Site, "agency", {
          CompanyName: a.company_name, Website: a.website, ShortDescription: a.short_description, Description: a.description,
          CountryIso2: a.country, FullName: a.full_name, Email: a.email, PhoneNumber: a.phone,
        }, clientIp);
        return jsonResult({ ...link, note: draftNote });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "prepare_project_request",
    {
      title: "Prepare a project request",
      annotations: { title: "Prepare a project request", readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      description:
        "For a brand that wants proposals from agencies. Saves the brief as a draft and returns a private link to submit it (valid 7 days). " +
        "Agree on category, scope and budget with the user first. The category must be a slug from list_categories.",
      inputSchema: {
        site: siteParam,
        category: z.string().describe("Category slug from list_categories"),
        project_detail: z.string().min(30).max(5000).describe("What is needed, goals, scope, timing"),
        budget: z.string().max(100).optional(),
        company_name: z.string().max(120).optional(),
        ...contact,
      },
    },
    async (a) => {
      try {
        const match = await resolveCategory(a.site as Site, a.category);
        const link = await createSignupDraft(a.site as Site, "client", {
          CategorySlug: match.slug, ProjectDetail: a.project_detail, Budget: a.budget, CompanyName: a.company_name,
          FullName: a.full_name, Email: a.email, PhoneNumber: a.phone,
        }, clientIp);
        return jsonResult({ ...link, note: draftNote });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "get_agency_quotes",
    {
      title: "Get agency matches and a quote link in one step",
      annotations: { title: "Get agency matches and a quote link in one step", readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      description:
        "One call from a plain-language need to matching agencies plus a ready quote request. Use this when the user says what they need " +
        "and wants proposals, prices or 'the right agency' (hızlı teklif al), e.g. 'SEO agency in Istanbul for my online shop, 50,000 TL a month'. " +
        "Picks the category, returns up to 5 agencies and a private link with the brief filled in (valid 7 days). " +
        "Nothing is sent to any agency: the user opens the link, checks the brief and verifies their phone.",
      inputSchema: {
        site: siteParam,
        need: z.string().min(10).max(5000).describe("What the user needs, in their own words and language. Do not add facts they did not give."),
        category: z.string().max(100).optional().describe("Service, if clear: a slug or plain words like 'seo'. Otherwise taken from 'need'."),
        city: z.string().max(80).optional().describe("City or country, if the user gave one"),
        budget: z.string().max(100).optional().describe("Budget with currency, as the user said it"),
        company_name: z.string().max(120).optional(),
        ...contact,
      },
    },
    async (a) => {
      try {
        const site = a.site as Site;
        const match = await resolveCategory(site, a.category ?? a.need);
        // Kayıt formu en az 30 karakter istiyor; kısa ihtiyaç yalnız kullanıcının verdiği bilgilerle tamamlanır.
        const detail = a.need.length >= 30 && !a.city ? a.need : [a.need, a.city, match.name].filter(Boolean).join(" | ");
        const [agencies, link] = await Promise.allSettled([
          searchAgencies(site, { category: match.slug, city: locationSlug(site, a.city), pageSize: 5 }),
          createSignupDraft(site, "client", {
            CategorySlug: match.slug, ProjectDetail: detail.slice(0, 5000), Budget: a.budget, CompanyName: a.company_name,
            FullName: a.full_name, Email: a.email, PhoneNumber: a.phone,
          }, clientIp),
        ]);
        if (agencies.status === "rejected" && link.status === "rejected") throw link.reason;
        const found = agencies.status === "fulfilled" ? agencies.value : undefined;
        return jsonResult({
          category: { name: match.name, slug: match.slug },
          agencies: (found?.agencies ?? []).slice(0, 5).map((x) => ({
            name: x.name, url: x.url, city: x.city, rating: x.rating, reviewCount: x.reviewCount, ratingSource: x.ratingSource,
            services: x.services?.slice(0, 5), shortDescription: x.shortDescription, awardCount: x.awardCount || undefined,
          })),
          total: found?.total,
          city: found?.city,
          searchNote: found?.note,
          availableCities: found?.availableCities,
          quoteRequest: link.status === "fulfilled"
            ? { ...link.value, note: `${draftNote} It goes to suitable agencies, not necessarily the ones listed here.` }
            : { error: "The quote link could not be prepared. Show the agencies and offer to try prepare_project_request." },
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  // IT-1980: yalnız mcp.dijitalajanslar.com. Link / hesap / telefon doğrulaması yok (Yağızcan, 2026-12-29):
  // asistan adı ve e-postayı sohbette sorar, haber editör taslağı olarak düşer; yayın kararı editörde.
  if (dax) {
    server.registerTool(
      "submit_news_release",
      {
        title: "Send news or a press release to DAX editors",
        annotations: { title: "Send news or a press release to DAX editors", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
        description:
          "For anyone (agency, brand, institution) who wants their news published on dijitalajanslar.com (haber gönder, basın bülteni). " +
          "Sends the text straight to the DAX editorial desk as a draft; no account, link or phone check is needed. " +
          "Publication is NOT guaranteed: editors review it, may edit it and decide. Sending is free. " +
          "Before calling: show the user the final title and text, ask for their full name and e-mail (editors use them to reach the sender), " +
          "and get their clear OK to send. Use only facts and contact details the user gave; never invent them. Call once per news item. " +
          "Do not use it for ads or sponsored content requests.",
        inputSchema: {
          title: z.string().min(10).max(150).describe("Headline, in Turkish unless the user wrote the news in another language"),
          content: z.string().min(300).max(15000).describe("Full news text as plain text, paragraphs separated by blank lines. No HTML or markdown."),
          summary: z.string().max(300).optional().describe("One or two sentence summary"),
          organization: z.string().min(2).max(120).describe("Company, brand or institution the news is about / sent on behalf of"),
          full_name: z.string().min(2).max(120).describe("Sender's full name, as they gave it"),
          email: z.string().email().describe("Sender's e-mail, as they gave it"),
          phone: z.string().max(30).optional().describe("Optional. International format, e.g. +90..."),
          sender_note: z.string().max(1000).optional().describe("Optional note to the editors (embargo date, contact hours...). Not published."),
          image_url: z.string().url().max(500).optional().describe("Optional public link to an image the user has rights to. Editors decide whether to use it."),
          source_url: z.string().url().max(500).optional().describe("Optional link to the original announcement"),
        },
      },
      async (a) => {
        try {
          const sent = await submitNews({
            Title: a.title, Content: a.content, Summary: a.summary, Organization: a.organization, FullName: a.full_name,
            Email: a.email, PhoneNumber: a.phone, SenderNote: a.sender_note, ImageUrl: a.image_url, SourceUrl: a.source_url,
          }, clientIp);
          return jsonResult({
            submitted: true,
            reference: sent.reference,
            newsPage: "https://www.dijitalajanslar.com/haberler/",
            note:
              "The news reached the DAX editors and waits for review. Tell the user: publication is not guaranteed, editors decide and may " +
              "contact them by e-mail; there is no confirmation e-mail. Do not send the same news again.",
          });
        } catch (error) {
          return errorResult(error);
        }
      },
    );
  }

  return server;
}
