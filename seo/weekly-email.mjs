/**
 * The Monday email: one to-do built from Search Console, Plausible and the
 * DataForSEO snapshot, then the week's numbers. Pure, so it is unit-tested;
 * seo/measure.mjs writes it to actions.md and seo/email-report.mjs sends it.
 */

/** A linking domain DataForSEO scores at or above this is junk. */
const SPAM_LINE = 30;

const daysBefore = (date, n) => new Date(Date.parse(date) - n * 86_400_000).toISOString().slice(0, 10);

/**
 * What the snapshot asks of us: searches at positions 4 to 30 (the live SERP
 * check is fresher than the Labs position, so it wins), and domains that
 * linked for the first time since `since`, split into real and junk.
 */
export function dfsFindings(snap, since) {
  const live = new Map((snap.serpChecks ?? []).map((s) => [s.keyword, s]));
  const searches = (snap.strikingDistance ?? []).map((k) => ({
    query: k.keyword,
    page: k.url,
    position: live.get(k.keyword)?.rank ?? k.rank,
    volume: k.sv || null,
  }));
  for (const s of snap.serpChecks ?? []) {
    if (s.rank && !searches.some((x) => x.query === s.keyword)) searches.push({ query: s.keyword, page: s.url, position: s.rank, volume: null });
  }
  const fresh = (snap.newReferringDomains ?? []).filter((d) => (d.first_seen ?? "").slice(0, 10) >= since);
  return {
    searches: searches.filter((s) => s.position >= 4 && s.position <= 30),
    links: fresh.filter((d) => (d.spam ?? 0) < SPAM_LINE),
    junk: fresh.filter((d) => (d.spam ?? 0) >= SPAM_LINE),
  };
}

/** Search Console misses and DataForSEO searches as one list, biggest first. */
export function chaseList(misses, dfsSearches) {
  const rows = misses.map((r) => ({ ...r, volume: null }));
  for (const s of dfsSearches) {
    const same = rows.filter((r) => r.query.toLowerCase() === s.query.toLowerCase());
    if (same.length) for (const r of same) r.volume = s.volume;
    else rows.push(s);
  }
  return rows.sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0) || (b.impressions ?? 0) - (a.impressions ?? 0)).slice(0, 15);
}

function numbers(snap, junk) {
  const o = snap.overview ?? {};
  const bl = snap.backlinks ?? {};
  const checks = snap.serpChecks ?? [];
  const ranked = checks.filter((s) => s.rank);
  const withAio = checks.filter((s) => s.hasAiOverview);
  const lines = [
    "## Numbers (DataForSEO, Canada)",
    "",
    `- ${o.count ?? 0} searches rank: ${o.top10 ?? 0} in the top 10, ${o.pos_11_20 ?? 0} at 11-20, ${o.pos_21_30 ?? 0} at 21-30. Estimated ${o.etv ?? 0} visits a month from them.`,
    `- ${bl.referring_main_domains ?? 0} sites link here (rank ${bl.rank ?? 0}), spam score ${bl.backlinks_spam_score ?? 0}%.`,
  ];
  if (junk.length) {
    const [lo, hi] = [Math.min(...junk.map((d) => d.spam)), Math.max(...junk.map((d) => d.spam))];
    const sites = junk.length === 1 ? "1 new linking site this week looks" : `${junk.length} new linking sites this week look`;
    lines.push(`- ${sites} like spam (${lo === hi ? lo : `${lo}-${hi}`}% spam score). Nothing to do: Google discounts links like these on its own.`);
  }
  if (checks.length) {
    const where = ranked.map((s) => `${s.keyword} #${s.rank}`).join(", ");
    lines.push(`- Core searches: in the top 30 for ${ranked.length} of ${checks.length}${where ? ` (${where})` : ""}. Cited in ${withAio.filter((s) => s.inAiOverview).length} of ${withAio.length} AI Overviews.`);
  }
  if (snap.aiMentions) lines.push(`- Mentions in Google AI answers: ${snap.aiMentions.total_count ?? 0}`);
  lines.push(`- DataForSEO cost: $${(snap.cost ?? 0).toFixed(2)}`, "");
  return lines;
}

/** The email. Empty when there is nothing to do, whatever the numbers say. */
export function weeklyEmail(date, { newSites = [], misses = [], dfs = null } = {}) {
  const found = dfs ? dfsFindings(dfs, daysBefore(date, 7)) : { searches: [], links: [], junk: [] };
  const chase = chaseList(misses, found.searches);
  const links = found.links.filter((d) => !newSites.some(([site]) => site === d.domain));
  const out = [];
  if (chase.length) {
    out.push(
      "## Searches to chase",
      "",
      "Google already shows these pages at positions 4 to 30. A better title, or the section the search asks for, can move them onto page one. Biggest first.",
      "",
    );
    for (const r of chase) {
      const facts = [`position ${r.position}`];
      if (r.volume) facts.push(`${r.volume} searches a month`);
      if (r.impressions != null) facts.push(`${r.impressions} impressions, ${r.clicks} clicks`);
      out.push(`- "${r.query}" on ${r.page}: ${facts.join(", ")}`);
    }
    out.push("");
  }
  if (newSites.length || links.length) {
    out.push("## New links", "", "Find each page and add it to seo/links/prospects.json as live.", "");
    for (const [site, visitors] of newSites) out.push(`- ${site} (${visitors} ${visitors === 1 ? "visitor" : "visitors"} this week)`);
    for (const d of links) out.push(`- ${d.domain} (linked ${d.first_seen.slice(0, 10)}, rank ${d.rank ?? 0})`);
    out.push("");
  }
  if (!out.length) return "";
  return [`# PocketChomp Weekly SEO (${date})`, "", ...out, ...(dfs ? numbers(dfs, found.junk) : [])].join("\n");
}
