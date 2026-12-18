// Accept metadata only. Never migrate individual choices, code, or publisher-supplied HTML.
export function inventory(data, origin, vendors) {
  if (data.suggestions) return data;
  const rows = Array.isArray(data)
    ? data
    : data.cookies ||
      data.Cookies ||
      data.DomainData?.Groups?.flatMap((g) => g.Cookies || []);
  if (!Array.isArray(rows) || !rows.length || rows.length > 5000)
    throw Error(
      "Choose a ConsentUI scan or a JSON cookie inventory and enter your site origin.",
    );
  const cookies = rows
    .map((row) => ({
      name: String(row?.Name ?? row?.name ?? "").slice(0, 128),
      domain: String(
        row?.Host ?? row?.Domain ?? row?.domain ?? row?.Provider ?? "",
      )
        .toLowerCase()
        .replace(/^\./, ""),
    }))
    .filter((c) => c.name);
  if (!cookies.length) throw Error("Cookie inventory contains no names.");
  const matches = vendors.filter((v) =>
    cookies.some(
      (c) =>
        v.cookies.some((prefix) => c.name.startsWith(prefix)) ||
        v.domains.some((d) => c.domain === d || c.domain.endsWith("." + d)),
    ),
  );
  return { origin, suggestions: { vendors: matches, cookies } };
}
