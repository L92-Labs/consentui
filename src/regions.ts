import type { Locale } from "./messages.js";
import type { Purpose } from "./core.js";

// Operational starting points. Local disclosures and purpose mapping belong to the publisher.
function market(
  name: string,
  codes: string,
  locale: Locale | "auto",
  review: string,
) {
  return { name, regions: codes.split(" "), locale, review };
}
export const markets = [
  market(
    "France · CNIL",
    "FR",
    "fr",
    "Check equal prominence for refusal and acceptance, tracker exemptions and renewal.",
  ),
  market(
    "EU / EEA · GDPR and ePrivacy",
    "AT BE BG HR CY CZ DK EE FI DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO",
    "auto",
    "Review local ePrivacy rules, vendor purposes, retention and withdrawal.",
  ),
  market(
    "Taiwan · PDPA",
    "TW",
    "zh-Hant",
    "Identify the collector, purposes, data categories, recipients, location, duration, rights and consequences of refusal.",
  ),
  market(
    "California · CCPA / CPRA",
    "US-CA",
    "auto",
    "Map every sale or sharing flow to marketing. Review GPC, privacy links and downstream requests.",
  ),
  market(
    "United Kingdom · UK GDPR / PECR",
    "GB",
    "en",
    "Review storage technologies, exceptions and withdrawal.",
  ),
  market(
    "South Korea · PIPA",
    "KR",
    "ko",
    "Review separate optional permissions and overseas transfers, recipients and retention.",
  ),
  market(
    "Québec · private sector privacy law",
    "CA-QC",
    "fr",
    "Review French notices, profiling and confidentiality settings.",
  ),
  market(
    "Alberta · PIPA",
    "CA-AB",
    "en",
    "Review private-sector scope, collection and service providers.",
  ),
  market(
    "British Columbia · PIPA",
    "CA-BC",
    "en",
    "Review reasonable purposes and third-party disclosures.",
  ),
  market(
    "Canada · PIPEDA",
    "CA",
    "auto",
    "Explain meaningful choices, consequences and disclosures. Check provincial scope.",
  ),
  market(
    "Brazil · LGPD",
    "BR",
    "pt-BR",
    "Document each purpose, legal basis, controller and withdrawal channel.",
  ),
  market(
    "Japan · APPI",
    "JP",
    "ja",
    "Review third-party provision, associated identifiers and international transfers.",
  ),
  market(
    "Singapore · PDPA",
    "SG",
    "auto",
    "Describe purposes, contact point and withdrawal process.",
  ),
];
export function marketFor(region: string) {
  const code = region.trim().toUpperCase();
  if (!/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(code)) return;
  const find = (v: string) => markets.find((m) => m.regions.includes(v));
  return find(code) ?? find(code.split("-")[0]);
}
export function regionalDefaults(
  purposes: readonly Purpose[],
  expiresInDays = 180,
) {
  return markets.map(({ regions, locale }) => ({
    regions: [...regions],
    locale,
    purposes: [...purposes],
    expiresInDays,
  }));
}
