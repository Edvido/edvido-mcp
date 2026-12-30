import assert from "node:assert/strict";
import { test } from "node:test";
import { locationSlug, matchCategory, slugify, type Category } from "./match.js";

const cat = (slug: string, name = slug): Category => ({ slug, name, url: `https://example.com/${slug}` });

const TR = [
  cat("seo-ajanslari", "SEO Ajansları"),
  cat("sosyal-medya-ajanslari", "Sosyal Medya Ajansları"),
  cat("web-tasarim-ajanslari", "Web Tasarım Ajansları"),
  cat("video-produksiyon-ajanslari", "Video Prodüksiyon Ajansları"),
  cat("performans-pazarlama-ajanslari", "Performans Pazarlama Ajansları"),
];
const EN = [cat("seo-agencies", "SEO Agencies"), cat("social-media-agencies", "Social Media Agencies"), cat("web-design-agencies", "Web Design Agencies")];

test("slugify folds Turkish letters and punctuation", () => {
  assert.equal(slugify("İstanbul Sosyal Medya Ajansı"), "istanbul-sosyal-medya-ajansi");
  assert.equal(slugify("  Web  Tasarım!  "), "web-tasarim");
});

test("exact slug or name wins", () => {
  assert.equal(matchCategory("seo-ajanslari", TR)?.slug, "seo-ajanslari");
  assert.equal(matchCategory("Web Tasarım Ajansları", TR)?.slug, "web-tasarim-ajanslari");
});

test("plain words find the category in both languages", () => {
  assert.equal(matchCategory("seo", TR)?.slug, "seo-ajanslari");
  assert.equal(matchCategory("sosyal medya", TR)?.slug, "sosyal-medya-ajanslari");
  assert.equal(matchCategory("social media", EN)?.slug, "social-media-agencies");
  assert.equal(matchCategory("google ads", TR)?.slug, "performans-pazarlama-ajanslari");
});

test("a term inside another word does not match", () => {
  assert.equal(matchCategory("seoul", TR), undefined);
});

test("the service next to the word agency is preferred", () => {
  assert.equal(matchCategory("video şirketim için seo ajansı", TR)?.slug, "seo-ajanslari");
});

test("unknown text returns nothing instead of a guess", () => {
  assert.equal(matchCategory("plumbing", EN), undefined);
  assert.equal(matchCategory("", EN), undefined);
});

test("locations: aliases, and no country filter on the Turkish sites", () => {
  assert.equal(locationSlug("edvido-global", "United States"), "usa");
  assert.equal(locationSlug("edvido-global", "NYC"), "new-york");
  assert.equal(locationSlug("edvido-global", "Londra"), "london");
  assert.equal(locationSlug("edvido-tr", "Türkiye"), undefined);
  assert.equal(locationSlug("dijitalajanslar", "İzmir"), "izmir");
  assert.equal(locationSlug("edvido-global", undefined), undefined);
});
