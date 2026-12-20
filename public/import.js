import { keyMatches } from "./signals.js";
// Accept metadata only. Never migrate individual choices, code, or publisher-supplied HTML.
export function inventory(data, origin, vendors) {
  if (data.suggestions) return data;
  const rows = Array.isArray(data)
    ? data
    : data.cookies ||
      data.Cookies ||
      data.cookie_categories?.flatMap((c) => c.cookies || []) ||
      data.categories?.flatMap((c) => c.cookies || []) ||
      data.vendors?.flatMap((v) => v.cookies || []) ||
      data.DomainData?.Groups?.flatMap((g) => g.Cookies || []);
  if (!Array.isArray(rows) || !rows.length || rows.length > 5000)
    throw Error(
      "Choose a ConsentUI scan or a JSON cookie inventory and enter your site origin.",
    );
  const cookies = rows
    .map((row) => ({
      name: String(
        row?.Name ??
          row?.name ??
          row?.cookie_name ??
          row?.cookie_id ??
          (typeof row === "string" ? row : ""),
      ).slice(0, 128),
      domain: String(
        row?.Host ??
          row?.Domain ??
          row?.domain ??
          row?.Provider ??
          row?.cookie_domain ??
          "",
      )
        .toLowerCase()
        .replace(/^\./, ""),
    }))
    .filter((c) => c.name);
  if (!cookies.length) throw Error("Cookie inventory contains no names.");
  const matches = vendors.filter((v) =>
    cookies.some(
      (c) =>
        v.cookies.some((prefix) => keyMatches(c.name, prefix)) ||
        v.domains.some((d) => c.domain === d || c.domain.endsWith("." + d)),
    ),
  );
  return { origin, suggestions: { vendors: matches, cookies } };
}

// RFC-style CSV, with spreadsheet quoting. Retain only inventory metadata.
export function parseInventory(text) {
  text = text.replace(/^\uFEFF/, "").trim();
  if (/^[\[{]/.test(text)) return JSON.parse(text);
  const sep = text.split(/\r?\n/, 1)[0].includes(";") ? ";" : ",";
  const rows = [];
  let line = [],
    cell = "",
    quoted = false;
  for (let i = 0; i <= text.length; i++) {
    const char = text[i] ?? "\n";
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (char === sep || char === "\n")) {
      line.push(cell.trim());
      cell = "";
      if (line.length > 100) throw Error("Too many inventory columns.");
      if (char === "\n") {
        rows.push(line);
        line = [];
      }
      if (rows.length > 5001) throw Error("Use up to 5,000 cookies.");
    } else cell += char;
  }
  if (quoted) throw Error("Incomplete CSV field.");
  const labels = rows.shift().map((s) => s.toLowerCase().replace(/[ _-]/g, ""));
  const name = labels.findIndex((s) =>
    ["cookiename", "name", "cookie", "cookieid"].includes(s),
  );
  const host = labels.findIndex((s) =>
    ["domain", "host", "provider", "cookiedomain"].includes(s),
  );
  if (name < 0) throw Error("Include a Cookie Name column in your CSV.");
  return rows.map((row) => ({ name: row[name], domain: row[host] }));
}
