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
export const catalogVersion = "2026.12";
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
  market(
    "Australia",
    "AU",
    "en",
    "Review overseas recipients and direct marketing.",
  ),
  market(
    "New Zealand",
    "NZ",
    "en",
    "Review offshore disclosure and retention.",
  ),
  market(
    "India",
    "IN",
    "auto",
    "Check commencement dates, age and parental authorization.",
  ),
  market(
    "China",
    "CN",
    "zh-Hans",
    "Review separate transfer consent and local processing.",
  ),
  market(
    "Hong Kong",
    "HK",
    "zh-Hant",
    "Review direct marketing notices and permitted uses.",
  ),
  market(
    "Thailand",
    "TH",
    "auto",
    "Check local language, withdrawal and transfers.",
  ),
  market(
    "Indonesia",
    "ID",
    "auto",
    "Review local disclosure and overseas transfers.",
  ),
  market(
    "Malaysia",
    "MY",
    "ms",
    "Review language choices and processor contracts.",
  ),
  market(
    "Philippines",
    "PH",
    "auto",
    "Review data subject rights and retention.",
  ),
  market(
    "Vietnam",
    "VN",
    "auto",
    "Check local notice and cross-border assessment.",
  ),
  market(
    "South Africa",
    "ZA",
    "auto",
    "Review electronic marketing and objection channels.",
  ),
  market(
    "Switzerland",
    "CH",
    "auto",
    "Review transparency, profiling and recipients abroad.",
  ),
  market(
    "Türkiye",
    "TR",
    "auto",
    "Check separate disclosure, permissions and transfer route.",
  ),
  market("UAE", "AE", "auto", "Preview Arabic and English on mobile. Check the applicable federal or free-zone rules and localize the privacy link."),
  market(
    "Mexico",
    "MX",
    "es",
    "Review privacy notice, rights and transfer terms.",
  ),
  market(
    "US states",
    "US-CO US-CT US-VA US-UT US-OR US-TX US-MT US-IA US-DE US-NH US-NJ US-NE US-MD US-MN US-RI US-TN US-KY US-IN US-FL",
    "en",
    "Review applicability, sale, targeted advertising, appeals and universal signals per state.",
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
