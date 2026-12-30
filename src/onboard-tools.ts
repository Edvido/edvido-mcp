// Agency setup tools: profile setup and every tab of the panel settings, on behalf of the agency.
// About · Account (name + phone) · Address · Awards · Billing details · Notifications · Opportunity preferences ·
// Portfolio · Reviews · Services · Team · Workspace · Global listing.
// CLOSED (the API rejects them too): password, account deletion, e-mail change, payments, cards, subscriptions, wallet.
// Endpoints and bodies are the same ones the panel settings screens use.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { CallOptions, OnboardSession } from "./onboard.js";
import { explainOnboardError } from "./onboard.js";

type Call = <T = unknown>(method: string, path: string, opts?: CallOptions) => Promise<T>;
type Json = Record<string, any>;

export const ONBOARD_INSTRUCTIONS = [
  "edvido-onboard: the user's OWN agency account on Edvido / Edvido Global / DijitalAjanslar, through their personal setup key. Every call acts as that agency, exactly like the agency panel Settings pages.",
  "First setup: get_setup_checklist → prefill_from_website (draft only, writes nothing) → fill each missing item → get_setup_checklist again.",
  "Before ANY write tool, show the user exactly what you will write (field → value) and wait for their OK. Never invent facts (addresses, years, clients, reviews, numbers); use the website or ask.",
  "Tools that contact other people need explicit OK with the recipients listed: invite_reviewers and add_review (email), portfolio client_email (review-invite email).",
  "Not possible with this connection (tell the user to use the panel): login e-mail / login phone / password change, inviting or removing panel users and roles, webhook test, payments, subscriptions, wallet.",
  "Language: Edvido Global writes English; Edvido TR and DijitalAjanslar write Turkish. Description, website, banner and presentation are saved per language (edit_language), so on TR sites also fill the English version when the user wants it.",
  "Website link: a clickable website link / backlink on the profile is a PAID add-on. If the user wants it, tell them to buy it in the panel: Settings → About → Profile link. It cannot be bought here.",
  "Global listing rule: free listing only in the country written on the agency website. Cities in other countries become pending; tell the user to upload a proof of address on the panel Listing page or email it to the documentEmail address returned by get_listing_options. Never say a pending city is live.",
  "NOT available here (send the user to the panel): password change, account deletion, login e-mail change, payments, cards, subscriptions, wallet.",
  "If no dedicated tool fits, use panel_read / panel_write with a v1/... path from the panel; the API rejects paths that are not allowed for setup keys.",
].join("\n");

const ok = (data: unknown) => ({
  content: [{ type: "text" as const, text: typeof data === "string" ? data : JSON.stringify(data ?? { ok: true }, null, 2) }],
});

const read = { readOnlyHint: true, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const destructive = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
const outbound = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };

const langArg = z.enum(["tr", "en"]).optional().describe("Which language version to write (default: site language)");
const enc = encodeURIComponent;

/** Keeps list responses short. */
const items = (d: unknown): Json[] => (Array.isArray(d) ? d : Array.isArray((d as Json)?.Items) ? (d as Json).Items : []);

export function registerOnboardTools(server: McpServer, session: OnboardSession, call: Call) {
  const isGlobal = session.project === "EdvidoGlobal";
  const isDax = session.project === "DijitalAjanslar";
  const portalBase = isDax ? "https://app.dijitalajanslar.com" : "https://app.edvido.com";

  const reg = <S extends z.ZodRawShape>(
    name: string,
    spec: { title: string; description: string; input?: S; annotations?: Json },
    fn: (args: z.objectOutputType<S, z.ZodTypeAny>) => Promise<unknown>,
  ) => {
    server.registerTool(
      name,
      { title: spec.title, description: spec.description, inputSchema: (spec.input ?? {}) as S, annotations: spec.annotations ?? read },
      (async (args: z.objectOutputType<S, z.ZodTypeAny>) => {
        try {
          return ok(await fn(args));
        } catch (e) {
          return { content: [{ type: "text" as const, text: explainOnboardError(e) }], isError: true };
        }
      }) as any,
    );
  };

  /** Public URL → a slug in our own storage (logo, banner, team photo, portfolio, presentation). */
  const importFromUrl = (url: string, kind: "image" | "file" = "image") =>
    call<string>("POST", "v1/OnboardToken/image-from-url", { body: { Url: url, Kind: kind } });

  // ================================================================ general / setup

  reg("get_setup_checklist", {
    title: "Setup checklist",
    description: `What is done and what is missing in this agency's profile (${session.companyName ?? "agency"}, site: ${session.project}), with the tool for each item. Call first and last.`,
  }, () => call("GET", "v1/OnboardToken/checklist"));

  reg("get_about_settings", {
    title: "Current profile (Settings data)",
    description: "Everything the Settings pages show: logo, banner, name, website, descriptions, presentation, founded year, team size, social links, address, work mode, public contact.",
    input: { edit_language: langArg },
  }, ({ edit_language }) => call("GET", "v1/Page/about-setting", { editLanguage: edit_language }));

  reg("prefill_from_website", {
    title: "Read website (AI draft)",
    description: "Reads the agency website (and optionally LinkedIn) and returns a DRAFT profile. Writes nothing. Up to 2-3 minutes. Max 5 per day.",
    input: { website_url: z.string().url(), linkedin_url: z.string().url().optional() },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, ({ website_url, linkedin_url }) =>
    call("POST", "v1/AgencyProfilePreview", {
      body: { WebsiteUrl: website_url, LinkedinUrl: linkedin_url, Language: session.language },
      timeoutMs: 170000,
    }));

  reg("panel_read", {
    title: "Panel read (generic)",
    description: "GET any allowed panel endpoint, e.g. v1/Award, v1/Sector?PageSize=1000. Use only when no dedicated tool fits.",
    input: { path: z.string().regex(/^v1\//, "must start with v1/"), query: z.record(z.any()).optional(), edit_language: langArg },
  }, ({ path, query, edit_language }) => call("GET", path, { query, editLanguage: edit_language }));

  reg("panel_write", {
    title: "Panel write (generic)",
    description: "POST/PUT/DELETE an allowed panel endpoint with the same body the panel sends. Use only when no dedicated tool fits; the API rejects disallowed paths (payments, password, account deletion, e-mail change).",
    input: {
      method: z.enum(["POST", "PUT", "DELETE"]),
      path: z.string().regex(/^v1\//, "must start with v1/"),
      body: z.any().optional(),
      edit_language: langArg,
    },
    annotations: destructive,
  }, ({ method, path, body, edit_language }) => call(method, path, { body, editLanguage: edit_language }));

  // ================================================================ About

  reg("update_basic_info", {
    title: "Name / website / founded year",
    description: "Display name, website and founded year (send current values for the ones that do not change). Website is saved for the edit language.",
    input: {
      company_nick_name: z.string().min(2).max(120),
      website: z.string(),
      year_establish: z.number().int().min(0).max(new Date().getFullYear()).optional().describe("Founded year (e.g. 2015) or years of experience (0-99)"),
      edit_language: langArg,
    },
    annotations: write,
  }, (a) => call("PUT", "v1/Provider/basic-information-v2", {
    body: { CompanyNickName: a.company_nick_name, WebSite: a.website, YearEstablish: a.year_establish },
    editLanguage: a.edit_language,
  }));

  reg("update_description", {
    title: "Short description + about text",
    description: "Short description (1-2 sentences, listing cards) and about text (simple HTML: <p>, <ul>, <strong>) for the edit language.",
    input: { short_description: z.string().min(20).max(300), description: z.string().min(140), edit_language: langArg },
    annotations: write,
  }, (a) => call("PUT", "v1/Provider/description", {
    body: { ShortDescription: a.short_description, Description: a.description },
    editLanguage: a.edit_language,
  }));

  if (isDax) {
    reg("update_dax_description", {
      title: "DijitalAjanslar description",
      description: "The separate DijitalAjanslar.com profile text (Turkish, simple HTML).",
      input: { short_description: z.string().min(20).max(300), description: z.string().min(140) },
      annotations: write,
    }, (a) => call("PUT", "v1/Provider/da-description", { body: { ShortDescription: a.short_description, Description: a.description } }));
  }

  reg("set_logo_from_url", {
    title: "Logo from image URL",
    description: "Downloads a PNG/JPG/WEBP logo from a public URL and sets it. SVG not accepted.",
    input: { image_url: z.string().url() },
    annotations: write,
  }, async ({ image_url }) => {
    const src = await importFromUrl(image_url);
    await call("PUT", "v1/User/image", { body: { ImageSrc: src } });
    return { ok: true, imageSrc: src };
  });

  reg("set_banner_from_url", {
    title: "Banner from image URL",
    description: "Profile cover image (wide, ~1600x400). Saved for the edit language.",
    input: { image_url: z.string().url(), edit_language: langArg },
    annotations: write,
  }, async ({ image_url, edit_language }) => {
    const src = await importFromUrl(image_url);
    await call("PUT", "v1/User/banner-image", { body: { ImageSrc: src }, editLanguage: edit_language });
    return { ok: true, imageSrc: src };
  });

  reg("set_presentation_from_url", {
    title: "Company presentation from file URL",
    description: "Agency presentation (PDF, PPT/PPTX, DOC/DOCX, max 10 MB) from a public URL. is_public: visitors can download it.",
    input: { file_url: z.string().url(), file_name: z.string().min(3), is_public: z.boolean().default(true), edit_language: langArg },
    annotations: write,
  }, async ({ file_url, file_name, is_public, edit_language }) => {
    const src = await importFromUrl(file_url, "file");
    await call("PUT", "v1/Provider/presentation", { body: { FileSrc: src, FileName: file_name, IsPublic: is_public }, editLanguage: edit_language });
    return { ok: true, fileSrc: src };
  });

  reg("update_social_links", {
    title: "Social links",
    description: "Only the links you send change; send an empty string to clear one.",
    input: {
      linkedin: z.string().optional(), instagram: z.string().optional(), facebook: z.string().optional(),
      twitter: z.string().optional(), youtube: z.string().optional(), behance: z.string().optional(), pinterest: z.string().optional(),
    },
    annotations: write,
  }, async (a) => {
    const page = await call<Json>("GET", "v1/Page/about-setting");
    const current: Json = page?.User?.Provider?.SocialMedia ?? {};
    const map: Record<string, string> = {
      linkedin: "LinkedinLink", instagram: "InstagramLink", facebook: "FacebookLink", twitter: "TwitterLink",
      youtube: "YoutubeLink", behance: "BehanceLink", pinterest: "PinterestLink",
    };
    const data: Json = {};
    for (const [k, field] of Object.entries(map)) data[field] = (a as Json)[k] ?? current[field] ?? "";
    return call("PUT", "v1/SocialMedia", { body: { Data: data } });
  });

  reg("get_profile_link_status", {
    title: "Paid website link (status)",
    description: "Whether the clickable website link add-on is active, its price and expiry. Buying happens ONLY in the panel (Settings → About → Profile link).",
  }, async () => ({ ...(await call<Json>("GET", "v1/ProfileLink/status")), howToBuy: `${portalBase}/provider/settings/about#profile-link` }));

  // ================================================================ Account (name + phone)

  reg("update_account_info", {
    title: "Contact name / public e-mail / public phone",
    description: "Contact person name and the public contact details shown on the profile (not the login e-mail/phone).",
    input: { name: z.string().min(2), public_mail: z.string().email().optional(), phone_number: z.string().optional() },
    annotations: write,
  }, async (a) => {
    const page = await call<Json>("GET", "v1/Page/about-setting");
    const u = page?.User ?? {};
    return call("PUT", "v1/Provider/account-information", {
      body: {
        Name: a.name,
        PublicMail: a.public_mail ?? u.Provider?.PublicMail ?? "",
        PhoneNumber: a.phone_number ?? u.Provider?.PhoneNumber ?? u.PhoneNumber ?? "",
      },
    });
  });

  // Changing the login phone is CLOSED here (a leaked key could take over SMS login) → done in the panel.

  // ================================================================ Address

  reg("list_countries", { title: "Countries", description: "Country ids (for cities, address, billing)." }, async () =>
    items(await call("GET", "v1/Country", { query: { PageSize: 1000 } })).map((c) => ({ id: c.Id, name: c.Name, iso2: c.Iso2 })));

  reg("list_cities", {
    title: "Find cities",
    description: "Search cities (optionally within a country) to get city_id.",
    input: { search: z.string().min(2), country_id: z.string().optional() },
  }, async ({ search, country_id }) =>
    items(await call("GET", "v1/City", { query: { Search: search, CountryId: country_id, PageSize: 30 } }))
      .map((c) => ({ id: c.Id, name: c.Name, countryId: c.CountryId })));

  reg("update_address", {
    title: "Main office address",
    description: "Main office address + work mode. Use the address written on the agency website.",
    input: {
      city_id: z.string(), country_id: z.string(), street_address: z.string().min(3),
      district: z.string().optional(), postal_code: z.string().optional(),
      lat: z.string().optional(), lng: z.string().optional(),
      work_mode: z.enum(["Office", "Hybrid", "Remote"]).default("Office"),
    },
    annotations: write,
  }, async (a) => {
    const page = await call<Json>("GET", "v1/Page/about-setting");
    const cur: Json = page?.User?.Provider?.ProviderAddress ?? {};
    return call("PUT", "v1/ProviderAddress", {
      body: {
        WorkMode: a.work_mode,
        Data: {
          ...cur,
          CityId: a.city_id, CountryId: a.country_id,
          StreetAddress: a.street_address, LongAddress: a.street_address,
          District: a.district ?? cur.District ?? "", PostalCode: a.postal_code ?? cur.PostalCode ?? "",
          Ltd: a.lat ?? cur.Ltd ?? "", Lng: a.lng ?? cur.Lng ?? "",
        },
      },
    });
  });

  reg("list_additional_addresses", { title: "Other offices", description: "Additional office addresses." }, () =>
    call("GET", "v1/ProviderAddress/additional"));

  const officeInput = {
    name: z.string().min(2).describe("Office label, e.g. London office"),
    city_id: z.string(), street_address: z.string().min(3),
    district: z.string().optional(), postal_code: z.string().optional(),
  };
  const officeBody = (a: Json) => ({
    Name: a.name, CityId: a.city_id, StreetAddress: a.street_address, LongAddress: a.street_address,
    District: a.district ?? "", PostalCode: a.postal_code ?? "",
  });
  reg("add_additional_address", { title: "Add office", description: "Adds another office address.", input: officeInput, annotations: write },
    (a) => call("POST", "v1/ProviderAddress/additional", { body: officeBody(a) }));
  reg("update_additional_address", { title: "Update office", description: "Updates an additional office.", input: { id: z.string(), ...officeInput }, annotations: write },
    (a) => call("PUT", `v1/ProviderAddress/additional/${enc(a.id)}`, { body: officeBody(a) }));
  reg("delete_additional_address", { title: "Delete office", description: "Deletes an additional office.", input: { id: z.string() }, annotations: destructive },
    ({ id }) => call("DELETE", `v1/ProviderAddress/additional/${enc(id)}`));

  // ================================================================ Awards

  reg("list_awards", { title: "Awards", description: "Awards on the profile." }, () =>
    call("GET", "v1/Award", { query: { PageSize: 100, PageIndex: 0 } }));
  const awardInput = {
    name: z.string().min(2), organization: z.string().min(2).describe("Awarding organization / category"),
    year: z.number().int().min(1950).max(new Date().getFullYear()).optional(), link: z.string().optional(),
  };
  const awardBody = (a: Json) => ({ Name: a.name, Category: a.organization, Year: a.year ?? new Date().getFullYear(), Link: a.link ?? "", LogoSrc: "" });
  reg("add_award", { title: "Add award", description: "Adds an award (only real awards).", input: awardInput, annotations: write },
    (a) => call("POST", "v1/Award", { body: awardBody(a) }));
  reg("update_award", { title: "Update award", description: "Updates an award.", input: { id: z.string(), ...awardInput }, annotations: write },
    (a) => call("PUT", `v1/Award/${enc(a.id)}`, { body: { Id: a.id, ...awardBody(a) } }));
  reg("delete_award", { title: "Delete award", description: "Deletes an award.", input: { id: z.string() }, annotations: destructive },
    ({ id }) => call("DELETE", `v1/Award/${enc(id)}`));

  // ================================================================ Billing details

  reg("get_billing_info", { title: "Billing details", description: "Invoice details (legal name, tax number/office, address). Not payments." }, () =>
    call("GET", "v1/Invoice/info"));
  reg("update_billing_info", {
    title: "Update billing details",
    description: "Invoice details. Only fields you send change.",
    input: {
      legal_name: z.string().optional(), tax_number: z.string().optional(), tax_office: z.string().optional(),
      country_id: z.string().optional(), city: z.string().optional(), district: z.string().optional(),
      zip_code: z.string().optional(), address: z.string().optional(),
    },
    annotations: write,
  }, async (a) => {
    const cur: Json = (await call<Json>("GET", "v1/Invoice/info")) ?? {};
    return call("PUT", "v1/Invoice/customer", {
      body: {
        Data: {
          ...cur,
          IsCompany: true,
          LegalName: a.legal_name ?? cur.LegalName, TaxNumber: a.tax_number ?? cur.TaxNumber, TaxOffice: a.tax_office ?? cur.TaxOffice,
          CountryId: a.country_id ?? cur.CountryId, City: a.city ?? cur.City, District: a.district ?? cur.District,
          ZipCode: a.zip_code ?? cur.ZipCode, LongAddress: a.address ?? cur.LongAddress,
        },
      },
    });
  });

  // ================================================================ Notifications

  reg("get_communication_preferences", { title: "Notification preferences", description: "Which channels get business opportunities and marketing messages." }, () =>
    call("GET", "v1/CommunicationPreference/me"));
  reg("update_communication_preferences", {
    title: "Update notification preferences",
    description: "Only the switches you send change.",
    input: {
      business_opportunity_email: z.boolean().optional(), business_opportunity_whatsapp: z.boolean().optional(), business_opportunity_sms: z.boolean().optional(),
      marketing_email: z.boolean().optional(), marketing_sms: z.boolean().optional(), marketing_whatsapp: z.boolean().optional(),
    },
    annotations: write,
  }, async (a) => {
    const cur: Json = (await call<Json>("GET", "v1/CommunicationPreference/me")) ?? {};
    const pick = (v: boolean | undefined, k: string) => (v === undefined ? !!cur[k] : v);
    return call("PUT", "v1/CommunicationPreference/me", {
      body: {
        ...cur,
        BusinessOpportunityEmail: pick(a.business_opportunity_email, "BusinessOpportunityEmail"),
        BusinessOpportunityWhatsapp: pick(a.business_opportunity_whatsapp, "BusinessOpportunityWhatsapp"),
        BusinessOpportunitySms: pick(a.business_opportunity_sms, "BusinessOpportunitySms"),
        MarketingEmail: pick(a.marketing_email, "MarketingEmail"),
        MarketingSms: pick(a.marketing_sms, "MarketingSms"),
        MarketingWhatsapp: pick(a.marketing_whatsapp, "MarketingWhatsapp"),
      },
    });
  });

  const platform = z.enum(["Discord", "Telegram", "Slack", "Microsoft Teams", "Custom"]);
  reg("list_webhooks", { title: "Lead webhooks", description: "Webhooks that receive new business opportunities (Discord, Slack, Telegram, Teams, custom)." }, () =>
    call("GET", "v1/Notify"));
  reg("add_webhook", {
    title: "Add lead webhook",
    description: "Adds a webhook for new opportunities.",
    input: { nickname: z.string().min(2), platform, webhook_url: z.string().url(), chat_id: z.string().optional().describe("Telegram only") },
    annotations: write,
  }, (a) => call("POST", "v1/Notify", { body: { Data: { Nickname: a.nickname, Platform: a.platform, WebhookUrl: a.webhook_url, ChatId: a.chat_id ?? "" } } }));
  reg("update_webhook", {
    title: "Update lead webhook",
    description: "Updates a webhook.",
    input: { id: z.string(), nickname: z.string().min(2), platform, webhook_url: z.string().url(), chat_id: z.string().optional() },
    annotations: write,
  }, (a) => call("PUT", "v1/Notify", { body: { Data: { Id: a.id, Nickname: a.nickname, Platform: a.platform, WebhookUrl: a.webhook_url, ChatId: a.chat_id ?? "" } } }));
  reg("delete_webhook", { title: "Delete lead webhook", description: "Deletes a webhook.", input: { id: z.string() }, annotations: destructive },
    ({ id }) => call("DELETE", `v1/Notify/${enc(id)}`));
  // The webhook test stays in the panel (the API posts to an arbitrary URL from the server, so it is closed to the key).

  // ================================================================ Opportunity preferences

  reg("get_opportunity_preferences", {
    title: "Opportunity preferences",
    description: "Which briefs the agency wants (budget, decision maker, audiences, industries, company sizes, scopes, blocked categories...). Keys are snake_case; list items are {id, slug, name, preference}.",
  }, () => call("GET", "v1/OpportunityPreference"));

  reg("update_opportunity_preferences", {
    title: "Update opportunity preferences",
    description:
      "Send ONLY the keys to change (snake_case, same shape as get_opportunity_preferences); they are merged into the current object. " +
      "Keys: budget_defined_only, decision_maker_only, professional_email_only, public_tender, all_opportunity_notifications, " +
      "all_opportunity_notifications_via_whatsapp, audiences[], businesses[], project_maturity[], company_revenues[], company_sizes[], " +
      "project_scopes[], industries[], blocked_category_ids[].",
    input: { changes: z.record(z.any()) },
    annotations: write,
  }, async ({ changes }) => {
    const cur: Json = (await call<Json>("GET", "v1/OpportunityPreference")) ?? {};
    return call("PUT", "v1/OpportunityPreference", { body: { Data: { ...cur, ...changes } } });
  });

  reg("get_match_options", {
    title: "Agency type / best categories / best sectors options",
    description: "Lists for 'describe yourself': agency types, categories, sectors (ids for the set_* tools).",
  }, () => call("GET", "v1/Page/match-setting"));
  reg("set_agency_types", { title: "Agency types", description: "Replaces the agency type selection.", input: { provider_type_ids: z.array(z.string()).min(1) }, annotations: write },
    ({ provider_type_ids }) => call("POST", "v1/UserProviderType", { body: { ProviderTypes: provider_type_ids } }));
  reg("set_best_categories", { title: "Strongest categories", description: "Replaces the 'best at' categories.", input: { category_ids: z.array(z.string()).min(1) }, annotations: write },
    ({ category_ids }) => call("POST", "v1/ProviderBestCategory", { body: { Categories: category_ids } }));
  reg("set_best_sectors", { title: "Strongest sectors", description: "Replaces the 'best at' industries.", input: { sector_ids: z.array(z.string()).min(1) }, annotations: write },
    ({ sector_ids }) => call("POST", "v1/ProviderBestSector", { body: { Sectors: sector_ids } }));

  // ================================================================ Services

  reg("list_categories", { title: "Service categories", description: "Categories the agency can add as services." }, async () =>
    items(await call("GET", "v1/Category/service-list", { query: { PageSize: 1000 } }))
      .map((c) => ({ id: c.Id, name: c.CategoryTranslation?.Name ?? c.Name })));
  reg("list_skills", { title: "Skills of a category", description: "Skill ids for a service category.", input: { category_id: z.string() } }, async ({ category_id }) =>
    items(await call("GET", "v1/Skill", { query: { PageSize: 100, CategoryId: category_id } })).map((s) => ({ id: s.Id, name: s.Name })));
  reg("list_services", { title: "Current services", description: "Services on the profile." }, () =>
    call("GET", "v1/UserService/list-with-translation", { query: { PageSize: 1000 } }));

  const skillsArg = z.array(z.object({ skill_id: z.string().optional(), name: z.string() })).optional()
    .describe("Skills: known ones with skill_id from list_skills, custom ones with name only");
  const serviceBody = (a: Json) => ({
    MinPrice: a.min_price ?? 0,
    Currency: a.currency ?? (isGlobal ? "USD" : "TRY"),
    DescriptionEn: a.description_en,
    DescriptionTr: a.description_tr ?? a.description_en,
    DescriptionTR: a.description_tr ?? a.description_en,
    UserServiceSkills: (a.skills ?? []).map((s: Json) => ({ SkillId: s.skill_id ?? null, Name: s.name, IsCustom: !s.skill_id })),
  });
  const serviceInput = {
    description_en: z.string().min(140).describe("English description, min 140 characters"),
    description_tr: z.string().optional(),
    min_price: z.number().min(0).optional(),
    currency: z.enum(["USD", "TRY", "EUR", "GBP"]).optional(),
    skills: skillsArg,
  };
  reg("add_service", { title: "Add service", description: "Adds one service (category) with description and skills.", input: { category_id: z.string(), ...serviceInput }, annotations: write },
    (a) => call("POST", "v1/UserService/", { body: { CategoryId: a.category_id, ...serviceBody(a) } }));
  reg("update_service", { title: "Update service", description: "Updates a service (the category itself cannot be changed; delete and add instead).", input: { id: z.string(), ...serviceInput }, annotations: write },
    (a) => call("PUT", `v1/UserService/${enc(a.id)}`, { body: { Id: a.id, ...serviceBody(a) } }));
  reg("delete_service", { title: "Delete service", description: "Removes a service.", input: { id: z.string() }, annotations: destructive },
    ({ id }) => call("DELETE", `v1/UserService/${enc(id)}`));

  // ================================================================ Portfolio

  reg("list_portfolio", { title: "Portfolio", description: "Case studies on the profile." }, () => call("GET", "v1/Portfolio"));
  reg("get_portfolio_item", { title: "Portfolio item", description: "One case study in full.", input: { id: z.string() } }, ({ id }) =>
    call("GET", `v1/Portfolio/get/${enc(id)}`));
  reg("get_portfolio_options", { title: "Portfolio form options", description: "Ids for expertise categories, sectors, project scopes and audiences." }, async () => {
    const [cats, sectors, scopes, audiences] = await Promise.all([
      call("GET", "v1/Category/with-translation", { query: { PageSize: 1000, IsPurchasable: true } }),
      call("GET", "v1/Sector", { query: { PageSize: 1000 } }),
      call("GET", "v1/ConstantValue", { query: { Type: "project_scopes", PageSize: 200 } }),
      call("GET", "v1/ConstantValue", { query: { Type: "audiences", PageSize: 200 } }),
    ]);
    const short = (d: unknown) => items(d).map((x) => ({ id: x.Id, name: x.CategoryTranslation?.Name ?? x.Name ?? x.Value ?? x.Key }));
    return { categories: short(cats), sectors: short(sectors), projectScopes: short(scopes), audiences: short(audiences) };
  });

  const portfolioInput = {
    title: z.string().min(3),
    what_was_done: z.string().min(50).describe("What the agency did (HTML allowed)"),
    challenges: z.string().optional(), solution: z.string().optional(), impact: z.string().optional(),
    client_name: z.string().optional(), client_location: z.string().optional(),
    project_link: z.string().optional(),
    budget: z.string().optional(), currency: z.string().optional(),
    start_date: z.string().optional().describe("YYYY-MM-DD"), end_date: z.string().optional().describe("YYYY-MM-DD"),
    sector_id: z.string().optional(), project_scope_id: z.string().optional(), audience_id: z.string().optional(),
    category_ids: z.array(z.string()).optional().describe("Expertise categories"),
    tags: z.array(z.string()).optional(),
    image_urls: z.array(z.string().url()).max(10).optional().describe("Public PNG/JPG images of the work"),
    video_url: z.string().optional().describe("YouTube or Vimeo link"),
    client_email: z.string().email().optional().describe("If set, the client gets a REVIEW-INVITE e-mail. Only with the user's explicit OK."),
  };
  const portfolioData = async (a: Json, base: Json = {}) => {
    const medias: Json[] = [];
    for (const url of a.image_urls ?? []) medias.push({ Type: "image", Link: await importFromUrl(url), Caption: "", Thumbnail: "" });
    if (a.video_url) medias.push({ Type: /vimeo/i.test(a.video_url) ? "vimeo" : "youtube", Link: a.video_url, Caption: "", Thumbnail: "" });
    return {
      ...base,
      Title: a.title, WhatWasDone: a.what_was_done,
      Challenges: a.challenges ?? base.Challenges ?? "", Solution: a.solution ?? base.Solution ?? "", Impact: a.impact ?? base.Impact ?? "",
      CompanyName: a.client_name ?? base.CompanyName ?? "", CompanyLocation: a.client_location ?? base.CompanyLocation ?? "",
      CampaignLink: a.project_link ?? base.CampaignLink ?? "",
      Budget: a.budget ?? base.Budget ?? "", Currency: a.currency ?? base.Currency ?? "",
      StartDate: a.start_date ?? base.StartDate, EndDate: a.end_date ?? base.EndDate,
      SectorId: a.sector_id ?? base.SectorId, ProjectScopeId: a.project_scope_id ?? base.ProjectScopeId, AudienceId: a.audience_id ?? base.AudienceId,
      Expertises: a.category_ids ? a.category_ids.map((id: string) => ({ CategoryId: id })) : base.Expertises ?? [],
      TagList: a.tags ?? base.TagList ?? [], Tags: (a.tags ?? base.TagList ?? []).join("&"),
      Medias: medias.length ? [...(base.Medias ?? []), ...medias] : base.Medias ?? [],
      ClientEmail: a.client_email ?? base.ClientEmail ?? "",
    };
  };
  reg("add_portfolio", {
    title: "Add portfolio item",
    description: "Adds one real case study. Images are imported from public URLs.",
    input: portfolioInput,
    annotations: write,
  }, async (a) => call("POST", "v1/Portfolio/insert", { body: { Data: await portfolioData(a) } }));
  reg("update_portfolio", {
    title: "Update portfolio item",
    description: "Updates a case study (reads it first; new image_urls are ADDED to existing media).",
    input: { id: z.string(), ...portfolioInput },
    annotations: write,
  }, async (a) => {
    const base: Json = (await call<Json>("GET", `v1/Portfolio/get/${enc(a.id)}`)) ?? {};
    return call("PUT", `v1/Portfolio/update/${enc(a.id)}`, { body: { Data: { ...(await portfolioData(a, base)), Id: a.id } } });
  });
  reg("delete_portfolio", { title: "Delete portfolio item", description: "Deletes a case study.", input: { id: z.string() }, annotations: destructive },
    ({ id }) => call("DELETE", `v1/Portfolio/${enc(id)}`));
  reg("reorder_portfolio", {
    title: "Reorder portfolio",
    description: "Sets display order: ids in the order to show (first = top).",
    input: { ids_in_order: z.array(z.string()).min(1) },
    annotations: write,
  }, ({ ids_in_order }) => call("PUT", "v1/Portfolio/priority", { body: { Items: ids_in_order.map((Id, i) => ({ Id, Priority: i + 1 })) } }));

  // ================================================================ Reviews

  reg("list_reviews", { title: "Reviews", description: "Client reviews on the profile (with approval status)." }, () =>
    call("GET", "v1/Comment", { query: { PageSize: 1000 } }));
  reg("get_review_link", { title: "Review request link", description: "A link the agency can send to clients to leave a review." }, async () => {
    const d = await call<Json | string>("GET", "v1/Comment/get-token");
    const token = typeof d === "string" ? d : d?.Token ?? d;
    return { link: `${portalBase}/reviews?userId=${enc(session.workspaceId)}&token=${enc(String(token))}` };
  });
  reg("reply_to_review", { title: "Reply to a review", description: "Public agency reply under a review.", input: { review_id: z.string(), reply: z.string().min(2) }, annotations: write },
    (a) => call("PUT", "v1/Comment/provider-answer/", { body: { Id: a.review_id, Response: a.reply } }));
  reg("invite_reviewers", {
    title: "Invite clients to review (sends e-mail)",
    description: "E-mails a review invitation to each address. Only addresses the user gave and confirmed.",
    input: { emails: z.array(z.string().email()).min(1).max(20) },
    annotations: outbound,
  }, ({ emails }) => call("POST", "v1/Comment/invite/", { body: { Emails: emails } }));
  reg("add_review", {
    title: "Add a client review (client must confirm by e-mail)",
    description: "Adds a review the client gave elsewhere; it stays unapproved until the client confirms via the e-mail sent to customer_business_email. Never write a review yourself.",
    input: {
      customer_full_name: z.string().min(2), customer_company_name: z.string().min(2), customer_business_email: z.string().email(),
      customer_position: z.string().optional(), comment: z.string().min(20), rating: z.number().min(1).max(5),
      category_id: z.string().optional(), sector_id: z.string().optional(), company_size_id: z.string().optional(),
      review_source: z.string().optional(), customer_logo_url: z.string().url().optional(),
    },
    annotations: outbound,
  }, async (a) => call("POST", "v1/Comment/insert/v2", {
    body: {
      Data: {
        CustomerFullName: a.customer_full_name, CustomerCompanyName: a.customer_company_name, CustomerBusinessEmail: a.customer_business_email,
        CustomerPosition: a.customer_position ?? "", CustomerComment: a.comment, Rating: a.rating,
        CategoryId: a.category_id, SectorId: a.sector_id, CompanySizeId: a.company_size_id, ReviewSource: a.review_source ?? "",
        CustomerCompanyLogoSrc: a.customer_logo_url ? await importFromUrl(a.customer_logo_url) : "",
        RecommendToOther: true,
      },
    },
  }));

  // ================================================================ Team

  reg("update_employee_count", { title: "Team size", description: "Number of employees.", input: { employee_count: z.number().int().min(1).max(100000) }, annotations: write },
    ({ employee_count }) => call("PUT", "v1/Provider/employee-count", { body: { EmployeeCount: employee_count } }));
  reg("list_team_members", { title: "Team members", description: "People shown on the profile." }, () =>
    call("GET", "v1/TeamMember", { query: { PageSize: 100, PageIndex: 0 } }));
  const memberInput = { name: z.string().min(2), title: z.string().min(2), photo_url: z.string().url().describe("Public photo URL"), linkedin_url: z.string().optional() };
  reg("add_team_member", { title: "Add team member", description: "Adds a person (name, title, photo required).", input: memberInput, annotations: write },
    async (a) => call("POST", "v1/TeamMember", { body: { Name: a.name, Title: a.title, ImageSrc: await importFromUrl(a.photo_url), LinkedInUrl: a.linkedin_url ?? "" } }));
  reg("update_team_member", {
    title: "Update team member",
    description: "Updates a person; photo_url optional (keeps the current photo).",
    input: { id: z.string(), name: z.string().min(2), title: z.string().min(2), photo_url: z.string().url().optional(), current_image_src: z.string().optional(), linkedin_url: z.string().optional() },
    annotations: write,
  }, async (a) => call("PUT", `v1/TeamMember/${enc(a.id)}`, {
    body: { Name: a.name, Title: a.title, ImageSrc: a.photo_url ? await importFromUrl(a.photo_url) : a.current_image_src ?? "", LinkedInUrl: a.linkedin_url ?? "" },
  }));
  reg("delete_team_member", { title: "Delete team member", description: "Removes a person.", input: { id: z.string() }, annotations: destructive },
    ({ id }) => call("DELETE", `v1/TeamMember/${enc(id)}`));

  // Workspace invites, roles and removal are CLOSED here (a leaked key could add a permanent admin) → done in the panel.

  // ================================================================ Global listing

  if (isGlobal) {
    reg("get_listing_options", {
      title: "Listing options (Global)",
      description: "Free listing on Edvido Global: selectable categories and cities, limits, current selection, home country (from the website), pending country requests.",
    }, async () => {
      const d = await call<Json>("GET", "v1/GlobalListing");
      if (!d) return d;
      return {
        maxCategory: d.MaxCategory, maxCity: d.MaxCity,
        homeCountry: d.HomeCountryName ?? "not determined yet (website / address)", homeCountryId: d.HomeCountryId,
        approvedCountryIds: d.ApprovedCountryIds, selectedCategoryIds: d.SelectedCategoryIds, selectedCityIds: d.SelectedCityIds,
        pendingCityIds: d.PendingCityIds, countryRequests: d.CountryRequests, livePages: d.Pages,
        categories: (d.Categories ?? []).map((c: Json) => ({ id: c.CategoryId, name: c.Name })),
        cities: (d.Cities ?? []).map((c: Json) => ({ id: c.CityId, name: c.Name, country: c.CountryName, countryId: c.CountryId })),
        documentEmail: d.DocumentEmail,
      };
    });
    reg("set_listing", {
      title: "Set listing categories and cities (Global)",
      description: "Saves the FULL selection (replaces the previous one): every category in every city. Cities outside the home country become pending until a proof of address is approved.",
      input: { category_ids: z.array(z.string()).min(1).max(10), city_ids: z.array(z.string()).min(1).max(2) },
      annotations: write,
    }, async (a) => {
      const d = await call<Json>("PUT", "v1/GlobalListing", { body: { CategoryIds: a.category_ids, CityIds: a.city_ids } });
      return { livePages: d?.Pages, pendingCityIds: d?.PendingCityIds, countryRequests: d?.CountryRequests, documentEmail: d?.DocumentEmail };
    });
  }
}
