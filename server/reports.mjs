export const feeds = {
  EDPB: "https://www.edpb.europa.eu/feed/news_en",
  CNIL: "https://www.cnil.fr/fr/rss.xml",
  "OPC Canada": "https://www.priv.gc.ca/en/rss/news/",
};
export function headlines(xml, source) {
  const base = new URL(feeds[source]),
    results = [];
  for (const [, item] of xml.matchAll(
    /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi,
  )) {
    const read = (tag) =>
      new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "i")
        .exec(item)?.[1]
        .trim()
        .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1")
        .replaceAll("&amp;", "&")
        .replaceAll("&quot;", '"')
        .replaceAll("&#039;", "'")
        .trim();
    const title = read("title"),
      link = read("link"),
      date = Date.parse(read("pubDate"));
    if (
      !title ||
      !link ||
      !Number.isFinite(date) ||
      date > Date.now() + 86400000
    )
      continue;
    let url;
    try {
      url = new URL(link, base);
    } catch {
      continue;
    }
    if (
      !url ||
      url.origin !== base.origin ||
      url.username ||
      url.password ||
      url.href.length > 1000
    )
      continue;
    results.push({ title: title.slice(0, 240), href: url.href, date });
    if (results.length >= 6) break;
  }
  if (!results.length) throw Error("No current items");
  return results;
}
async function readFeed(source) {
  const response = await fetch(feeds[source], {
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error("Feed unavailable " + response.status);
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let size = 0,
    xml = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 1048576) {
      await reader.cancel();
      throw Error("Feed too large");
    }
    xml += decoder.decode(value, { stream: true });
  }
  return headlines(xml + decoder.decode(), source);
}
const regions = ["EU", "ASIA", "US"];
export async function refreshReports(env, group) {
  const db = (q, ...p) => env.DB.prepare(q).bind(...p);
  const names =
    group === "regions"
      ? regions.filter((name) => env[name])
      : Object.keys(feeds);
  for (const name of names) {
    const now = Date.now();
    const lease = await db(
      `INSERT INTO service_reports(name,attempted) VALUES(?,?)
   ON CONFLICT(name) DO UPDATE SET attempted=excluded.attempted
   WHERE attempted<? RETURNING name`,
      name,
      now,
      now - 5.5 * 3600000,
    ).first();
    if (!lease) continue;
    try {
      const payload =
        group === "regions"
          ? await (await env[name].fetch("https://internal/check")).json()
          : await readFeed(name);
      await db(
        "UPDATE service_reports SET updated=?,payload=? WHERE name=? AND attempted=?",
        Date.now(),
        JSON.stringify(payload),
        name,
        now,
      ).run();
    } catch (error) {
      console.warn("Refresh failed", name, error.message);
    }
  }
}
export async function reports(env, group) {
  const names = group === "regions" ? regions : Object.keys(feeds);
  const { results } = await env.DB.prepare(
    "SELECT name,attempted,updated,payload FROM service_reports WHERE name IN (?,?,?)",
  )
    .bind(...names)
    .all();
  return results.map(({ payload, ...row }) => ({
    ...row,
    data: payload ? JSON.parse(payload) : null,
  }));
}
