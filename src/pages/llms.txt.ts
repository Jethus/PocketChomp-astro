/**
 * /llms.txt — a plain-text map of the site for AI answer engines and crawlers
 * that read it (https://llmstxt.org). Generated at build time so the blog,
 * calculator and comparison lists stay in step with the content collections.
 */
import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { getPublishedPosts } from "../lib/blog";
import { canadianFoodsFigure, countedOn, foodsFigure } from "../lib/foodStats";
import { PLAY_STORE_URL } from "../consts";
import { fillMenu, getLiveRestaurants, getMenu } from "../lib/restaurants";

export const GET: APIRoute = async ({ site }) => {
  const base = (site ?? new URL("https://pocketchomp.com")).href.replace(/\/$/, "");
  const [posts, tools, comparisons, restaurants] = await Promise.all([
    getPublishedPosts(),
    getCollection("tools"),
    getCollection("comparisons"),
    getLiveRestaurants(),
  ]);

  const line = (path: string, title: string, note: string) => `- [${title}](${base}${path}): ${note}`;

  const text = `# PocketChomp

> PocketChomp is a Canadian calorie counter and macro tracker, made in Toronto and built on products from the stores Canadians actually shop at, plus Canadian menus from chains like Tim Hortons, McDonald's, Harvey's and Swiss Chalet. Barcode scanning, label scanning and every micronutrient are free, no account is needed, and there are no ads. Your data stays yours: logs are stored on the phone by default, and the app keeps a receipt of everything it sends. A paid tier, PocketChomp+, adds photo and voice logging, recipe import and adaptive calorie targets; it never paywalls the basics. Android only for now.

Key facts:

- Platform: Android, on Google Play in Canada and the US (${PLAY_STORE_URL}). iOS is planned, not available.
- Outside Canada: available on Google Play in Canada and the US. USDA foods ship in the app and barcode lookups fall back to Open Food Facts worldwide; US store-brand coverage is thinner than Canadian.
- Food database: ${foodsFigure}+ foods, ${canadianFoodsFigure}+ of them Canadian (counted ${countedOn}), built on Health Canada's Canadian Nutrient File, USDA, Canadian store and house brands, Canadian restaurant menus, and Open Food Facts. Breakdown by source: ${base}/database
- PocketChomp+ price: CA$6.99 a month or CA$39.99 a year. The annual plan has a 14-day free trial; the monthly plan has none.
- Free tier: barcode scanning, label scanning, all micronutrients, offline logging, custom goals. No ads on any tier.
- Privacy: logs are written to the phone first. Sync is opt-in. No account is needed to use the app. The data receipt (Settings › Privacy & Data) lists everything the app sends, and user data is never sold.
- Made by a solo developer in Toronto, Canada.

## Pages

${line("/", "Home", "What PocketChomp is, the Google Play link, and the email list for news and iOS.")}
${line("/database", "What's in the food database", "Counts by source, how entries are checked, and what is not covered well yet.")}
${line("/plus", "Free vs PocketChomp+", "Feature-by-feature comparison of the free tier and the paid tier, with pricing.")}
${line("/support", "Support", "Contact, subscription management, data export and deletion.")}
${line("/tools", "Calculators", "Free calorie, macro, TDEE and BMR calculators. No account, nothing stored.")}
${line("/blog", "Blog", "Field notes on building the app and reference posts on nutrition numbers.")}

## Calculators

${tools.map((t) => line(`/tools/${t.id}`, t.data.h1, t.data.metaDescription)).join("\n")}

## Comparisons

${comparisons.map((c) => line(`/vs/${c.id}`, c.data.h1, c.data.metaDescription)).join("\n")}

## Restaurant nutrition

${line("/restaurants", "Canadian restaurant nutrition", "Per-serving nutrition for Canadian chains, from each chain's own published numbers.")}
${restaurants.map((r) => line(`/restaurants/${r.id}`, r.data.h1, fillMenu(r.data.metaDescription, getMenu(r.id)))).join("\n")}

## Blog

${posts.map((p) => line(`/blog/${p.id}`, p.data.title, p.data.description)).join("\n")}

## Legal

${line("/privacy", "Privacy policy", "What the app and site collect, and what they do not.")}
${line("/terms", "Terms of service", "Terms for using the app and PocketChomp+.")}
${line("/delete-account", "Delete your account", "How to delete an account and its synced data.")}
`;

  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
