import { describe, expect, it } from "vitest";
import { contentHash, parsePage, pathFromFile } from "./lib/page.mjs";
import { botAllowed, runRules, staleDates } from "./lib/rules.mjs";
import { ledgerProblems, priceSigns } from "./links/policy.mjs";
import { changedUrls } from "./indexnow.mjs";
import { channelOf, nearMisses, summarise } from "./measure.mjs";
import { chaseList, dfsFindings, weeklyEmail } from "./weekly-email.mjs";
import { formatDfsReport, isOwnDomain } from "./dfs-weekly.mjs";

const SITE = "https://pocketchomp.com";
const config = { site: SITE, host: "pocketchomp.com", answerBots: ["Googlebot", "OAI-SearchBot"], trainingBots: ["GPTBot"], llmsExempt: [] };
const words = Array.from({ length: 130 }, (_, n) => `word${n}`).join(" ");

function html({ path, title = `Title ${path}`, description = `A description of ${path} that is long enough to pass the length check.`, head = "", body = "", canonical }) {
  const url = canonical ?? (path === "/" ? `${SITE}/` : SITE + path);
  return `<!doctype html><html lang="en-CA"><head><title>${title}</title><meta name="description" content="${description}"><link rel="canonical" href="${url}">${head}</head><body><main><h1>${title}</h1><p>${words}</p>${body}</main></body></html>`;
}

function audit(specs, extra = {}) {
  const pages = specs.map((s) => parsePage(html(s), s.path));
  return runRules({
    pages,
    files: new Set(),
    sitemapUrls: pages.filter((p) => !p.noindex).map((p) => (p.path === "/" ? SITE : SITE + p.path)),
    robotsTxt: "User-agent: *\nAllow: /\nSitemap: https://pocketchomp.com/sitemap-index.xml",
    llmsTxt: pages.map((p) => `- [x](${p.path === "/" ? SITE : SITE + p.path}): note`).join("\n"),
    linkTargets: [],
    allowOutbound: [],
    config,
    today: "2026-11-16",
    ...extra,
  });
}

const home = { path: "/", body: '<a href="/tools">Tools</a>' };
const tools = { path: "/tools", body: '<a href="/">Home</a>' };
const rulesHit = (findings, level = "error") => findings.filter((f) => f.level === level).map((f) => f.rule);

describe("page", () => {
  it("maps built files to paths", () => {
    expect(pathFromFile("index.html")).toBe("/");
    expect(pathFromFile("tools\\tdee-calculator\\index.html")).toBe("/tools/tdee-calculator");
    expect(pathFromFile("404.html")).toBe("/404");
  });

  it("hashes what a reader sees, not the markup around it", () => {
    const a = parsePage(html({ path: "/a" }), "/a");
    const b = parsePage(html({ path: "/a", head: '<link rel="stylesheet" href="/_astro/x.123.css">' }), "/a");
    const c = parsePage(html({ path: "/a", body: "<p>One new sentence.</p>" }), "/a");
    expect(contentHash(a)).toBe(contentHash(b));
    expect(contentHash(a)).not.toBe(contentHash(c));
  });
});

describe("rules", () => {
  it("passes a clean two-page site", () => {
    expect(audit([home, tools])).toEqual([]);
  });

  it("catches a broken link, an orphan and a duplicate title", () => {
    const findings = audit([{ ...home, body: '<a href="/gone">x</a>' }, { ...tools, title: "Title /" }]);
    expect(rulesHit(findings).sort()).toEqual(["link", "orphan", "title"]);
  });

  it("catches a wrong canonical and a page missing from the sitemap", () => {
    expect(rulesHit(audit([home, tools], { sitemapUrls: [SITE] }))).toEqual(["sitemap"]);
    expect(rulesHit(audit([home, { ...tools, canonical: `${SITE}/tools/` }]))).toEqual([]);
    expect(rulesHit(audit([home, { ...tools, canonical: `${SITE}/calculators` }]))).toEqual(["canonical"]);
  });

  it("keeps noindex pages out of the sitemap and out of the orphan check", () => {
    const thanks = { path: "/thanks", head: '<meta name="robots" content="noindex">' };
    expect(audit([home, tools, thanks], { sitemapUrls: [SITE, `${SITE}/tools`] })).toEqual([]);
    expect(rulesHit(audit([home, tools, thanks], { sitemapUrls: [SITE, `${SITE}/tools`, `${SITE}/thanks`] }))).toEqual(["sitemap"]);
  });

  it("requires FAQ markup to match the page", () => {
    const ld = (q, a) => `<script type="application/ld+json">${JSON.stringify({ "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } }] })}</script>`;
    const visible = "<h2>Is it free?</h2><p>Yes, the basics are.</p>";
    expect(audit([home, { ...tools, body: tools.body + visible + ld("Is it free?", "Yes, the basics are.") }])).toEqual([]);
    expect(rulesHit(audit([home, { ...tools, body: tools.body + visible + ld("Is it free?", "Completely.") }]))).toEqual(["jsonld"]);
  });

  it("rejects a date in the future and a blocked snippet", () => {
    const future = `<script type="application/ld+json">{"@type":"BlogPosting","dateModified":"2026-12-01"}</script>`;
    expect(rulesHit(audit([home, { ...tools, body: tools.body + future }]))).toEqual(["date"]);
    expect(rulesHit(audit([home, { ...tools, head: '<meta name="robots" content="nosnippet">' }]))).toEqual(["snippet"]);
  });

  it("never lets the site link back to a site in the link ledger", () => {
    const linked = { ...tools, body: tools.body + '<a href="https://www.example-blog.ca/apps">a blog</a>' };
    expect(rulesHit(audit([home, linked], { linkTargets: [{ domain: "example-blog.ca" }] }))).toEqual(["exchange"]);
    expect(audit([home, linked], { linkTargets: [{ domain: "example-blog.ca" }], allowOutbound: [{ domain: "example-blog.ca" }] })).toEqual([]);
    expect(audit([home, linked])).toEqual([]);
  });

  it("reads robots.txt per crawler", () => {
    const robots = "User-agent: *\nAllow: /\n\nUser-agent: OAI-SearchBot\nDisallow: /\n\nUser-agent: GPTBot\nDisallow: /";
    expect(botAllowed(robots, "Googlebot")).toBe(true);
    expect(botAllowed(robots, "OAI-SearchBot")).toBe(false);
    const findings = audit([home, tools], { robotsTxt: robots });
    expect(rulesHit(findings)).toEqual(["robots"]);
    expect(rulesHit(findings, "warn")).toEqual(["robots", "robots"]);
  });

  it("flags a checked date that has gone stale", () => {
    const entries = [{ path: "/restaurants/a", field: "checked", date: "2026-06-01" }, { path: "/restaurants/b", field: "checked", date: "2026-11-01" }];
    expect(staleDates(entries, 120, "2026-11-16").map((f) => f.path)).toEqual(["/restaurants/a"]);
  });
});

describe("link policy", () => {
  const good = { domain: "example.ca", page: "https://example.ca/apps", type: "resource-page", status: "found", target: "/", why: "lists Canadian apps" };

  it("accepts a well-formed prospect", () => {
    expect(ledgerProblems({ prospects: [good], allowOutbound: [] })).toEqual([]);
  });

  it("refuses to keep a site that asked for something in return", () => {
    expect(ledgerProblems({ prospects: [{ ...good, asksForReturn: true }], allowOutbound: [] })).toHaveLength(1);
    expect(ledgerProblems({ prospects: [{ ...good, asksForReturn: true, status: "dropped", dropReason: "wanted a link back" }], allowOutbound: [] })).toEqual([]);
  });

  it("spots a price on a page", () => {
    expect(priceSigns("We accept sponsored posts. Contact us for advertising rates.")).toContain("sells placements");
    expect(priceSigns("Happy to do a link exchange with similar sites.")).toContain("asks for a link in return");
    expect(priceSigns("Apps our dietitians recommend to clients.")).toEqual([]);
  });
});

describe("indexnow", () => {
  it("submits new, changed and removed URLs only", () => {
    const before = { a: "1", b: "1", c: "1" };
    const after = { a: "1", b: "2", d: "1" };
    expect(changedUrls(before, after)).toEqual(["b", "c", "d"]);
  });
});

describe("measure", () => {
  it("sorts referrers into channels", () => {
    expect(["Google", "chatgpt.com", "Reddit", "Direct / None", "perplexity.ai"].map(channelOf)).toEqual(["search", "ai", "referral", "direct", "ai"]);
  });

  it("totals visitors by channel and landing page", () => {
    const s = summarise([
      { source: "Google", page: "/", visitors: 3 },
      { source: "chatgpt.com", page: "/", visitors: 19 },
      { source: "chatgpt.com", page: "/blog/x", visitors: 4 },
      { source: "Direct / None", page: "/", visitors: 200 },
    ]);
    expect(s.channels).toEqual({ search: 3, ai: 23, referral: 0, direct: 200 });
    expect(s.pages["/"]).toEqual({ search: 3, ai: 19 });
  });

  it("keeps only searches within reach", () => {
    const rows = [
      { query: "top", position: 1.2, impressions: 90 },
      { query: "near", position: 12, impressions: 40 },
      { query: "far", position: 61, impressions: 300 },
      { query: "rare", position: 9, impressions: 2 },
    ];
    expect(nearMisses(rows).map((r) => r.query)).toEqual(["near"]);
  });

});

describe("weekly email", () => {
  const tims = { query: "tims nutrition", page: "/restaurants/tim-hortons", position: 8.2, impressions: 40, clicks: 1 };
  const snap = {
    date: "2026-11-30",
    cost: 0.1315,
    overview: { count: 108, top10: 0, pos_11_20: 1, pos_21_30: 1, etv: 26.2 },
    backlinks: { rank: 72, referring_main_domains: 35, backlinks_spam_score: 53 },
    newReferringDomains: [
      { domain: "junk.xyz", rank: 0, spam: 90, first_seen: "2026-11-29 08:00:00" },
      { domain: "madeinca.ca", rank: 210, spam: 0, first_seen: "2026-11-28 10:00:00" },
      { domain: "old.ca", rank: 50, spam: 0, first_seen: "2026-11-01 10:00:00" },
    ],
    strikingDistance: [
      { keyword: "myfitnesspal canada", rank: 19, sv: 590, kd: 21, url: "/blog/what-calorie-counters-cost-in-canada" },
      { keyword: "mcdonald nutrition canada", rank: 30, sv: 1900, kd: 21, url: "/restaurants/mcdonalds" },
      { keyword: "Tims Nutrition", rank: 9, sv: 880, kd: 10, url: "/restaurants/tim-hortons" },
    ],
    serpChecks: [
      { keyword: "myfitnesspal canada", rank: 9, url: "/blog/what-calorie-counters-cost-in-canada", hasAiOverview: true, inAiOverview: false },
      { keyword: "protein calculator", rank: 2, url: "/tools/protein-calculator", hasAiOverview: true, inAiOverview: true },
      { keyword: "pocketchomp", rank: null, url: null, hasAiOverview: false, inAiOverview: false },
    ],
  };

  it("emails nothing when there is nothing to do", () => {
    expect(weeklyEmail("2026-11-23", {})).toBe("");
  });

  it("emails the Search Console to-do without a DataForSEO snapshot", () => {
    const text = weeklyEmail("2026-11-23", { newSites: [["reddit.com", 3]], misses: [tims] });
    expect(text.split("\n")[0]).toBe("# PocketChomp Weekly SEO (2026-11-23)");
    expect(text).toContain('- "tims nutrition" on /restaurants/tim-hortons: position 8.2, 40 impressions, 1 clicks');
    expect(text).toContain("- reddit.com (3 visitors this week)");
    expect(text).not.toContain("## Numbers");
  });

  it("finds searches in reach, preferring the live position, and only this week's real links", () => {
    const found = dfsFindings(snap, "2026-11-23");
    expect(found.searches.map((s) => [s.query, s.position])).toEqual([
      ["myfitnesspal canada", 9],
      ["mcdonald nutrition canada", 30],
      ["Tims Nutrition", 9],
    ]);
    expect(found.links.map((d) => d.domain)).toEqual(["madeinca.ca"]);
    expect(found.junk.map((d) => d.domain)).toEqual(["junk.xyz"]);
  });

  it("merges both sources into one list, biggest search first", () => {
    const list = chaseList([tims, { ...tims, query: "nutrition chart canada", impressions: 7, clicks: 0 }], dfsFindings(snap, "2026-11-23").searches);
    expect(list.map((r) => r.query)).toEqual(["mcdonald nutrition canada", "tims nutrition", "myfitnesspal canada", "nutrition chart canada"]);
    expect(list[1]).toMatchObject({ volume: 880, impressions: 40 });
  });

  it("puts the DataForSEO to-do and numbers in the same email", () => {
    const text = weeklyEmail("2026-11-30", { newSites: [["alternativeto.net", 1]], misses: [tims], dfs: snap });
    expect(text).toContain('- "mcdonald nutrition canada" on /restaurants/mcdonalds: position 30, 1900 searches a month');
    expect(text).toContain('- "tims nutrition" on /restaurants/tim-hortons: position 8.2, 880 searches a month, 40 impressions, 1 clicks');
    expect(text).toContain("- madeinca.ca (linked 2026-11-28, rank 210)");
    expect(text).not.toContain("old.ca");
    expect(text).toContain("1 new linking site this week looks like spam (90% spam score)");
    expect(text).toContain("in the top 30 for 2 of 3 (myfitnesspal canada #9, protein calculator #2). Cited in 1 of 2 AI Overviews.");
    expect(text).toContain("- DataForSEO cost: $0.13");
  });
});

describe("dfs-weekly", () => {
  it("formats week-over-week deltas and AI Overview status", () => {
    const prev = {
      date: "2026-11-17",
      overview: { count: 51, top10: 0, pos_11_20: 1, pos_21_30: 1, etv: 23.8 },
      backlinks: { rank: 72, referring_main_domains: 34, backlinks_spam_score: 52 },
    };
    const curr = {
      date: "2026-11-24",
      cost: 0.095,
      overview: { count: 64, top10: 3, pos_11_20: 4, pos_21_30: 2, etv: 41.2 },
      backlinks: { rank: 85, referring_main_domains: 38, backlinks_spam_score: 44 },
      newReferringDomains: [{ domain: "madeinca.ca", rank: 210, spam: 0, first_seen: "2026-11-22 10:00:00" }],
      serpChecks: [{ keyword: "myfitnesspal alternative canada", rank: 8, url: "/vs/myfitnesspal", hasAiOverview: true, inAiOverview: true }],
      strikingDistance: [{ keyword: "canadian nutrient file", rank: 14, sv: 1300, kd: 6, url: "/database" }],
      aiMentions: { total_count: 2 },
    };
    const md = formatDfsReport(curr, prev);
    expect(md.split("\n")[0]).toBe("# PocketChomp Weekly SEO Report (2026-11-24)");
    expect(md).toContain("Ranked keywords: **64** (+13)");
    expect(md).toContain("Top 10: **3** (+3)");
    expect(md).toContain("Backlinks spam score: **44%** (-8)");
    expect(md).toContain("| myfitnesspal alternative canada | 8 | YES | /vs/myfitnesspal |");
    expect(md).toContain("madeinca.ca");
    expect(md).toContain("Mentions: **2**");
  });

  it("renders failed SERP checks without aborting the report", () => {
    const md = formatDfsReport({
      date: "2026-12-08",
      cost: 0.05,
      serpChecks: [{ keyword: "pocketchomp", rank: null, url: null, hasAiOverview: false, inAiOverview: false, error: "40101" }],
    });
    expect(md).toContain("| pocketchomp | err | error | — |");
  });

  it("matches only pocketchomp.com hostnames, not third-party /goto redirects", () => {
    expect(isOwnDomain("https://pocketchomp.com/blog/x", "pocketchomp.com")).toBe(true);
    expect(isOwnDomain("https://www.pocketchomp.com/", "www.pocketchomp.com")).toBe(true);
    expect(isOwnDomain("https://other.com/goto?url=https://pocketchomp.com", "other.com")).toBe(false);
  });
});
