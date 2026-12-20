// Fixed browser profiles shared by the public UI, Worker and standalone scanner.
// These never change the outgoing IP or override a site's location decision.
export const profiles = Object.fromEntries([
  ["default", "Browser default", "en-US", "UTC"],
  ["au", "Australia", "en-AU", "Australia/Sydney"],
  ["at", "Austria", "de-AT", "Europe/Vienna"],
  ["br", "Brazil", "pt-BR", "America/Sao_Paulo"],
  ["ca", "Canada", "en-CA", "America/Toronto"],
  ["ca-ab", "Canada · Alberta", "en-CA", "America/Edmonton"],
  ["ca-bc", "Canada · British Columbia", "en-CA", "America/Vancouver"],
  ["ca-qc", "Canada · Québec", "fr-CA", "America/Toronto"],
  ["cn", "China", "zh-CN", "Asia/Shanghai"],
  ["fr", "France", "fr-FR", "Europe/Paris"],
  ["de", "Germany", "de-DE", "Europe/Berlin"],
  ["hk", "Hong Kong", "zh-HK", "Asia/Hong_Kong"],
  ["in", "India", "en-IN", "Asia/Kolkata"],
  ["id", "Indonesia", "id-ID", "Asia/Jakarta"],
  ["jp", "Japan", "ja-JP", "Asia/Tokyo"],
  ["my", "Malaysia", "ms-MY", "Asia/Kuala_Lumpur"],
  ["mx", "Mexico", "es-MX", "America/Mexico_City"],
  ["nz", "New Zealand", "en-NZ", "Pacific/Auckland"],
  ["ph", "Philippines", "en-PH", "Asia/Manila"],
  ["sg", "Singapore", "en-SG", "Asia/Singapore"],
  ["za", "South Africa", "en-ZA", "Africa/Johannesburg"],
  ["kr", "South Korea", "ko-KR", "Asia/Seoul"],
  ["ch", "Switzerland", "de-CH", "Europe/Zurich"],
  ["tw", "Taiwan", "zh-TW", "Asia/Taipei"],
  ["th", "Thailand", "th-TH", "Asia/Bangkok"],
  ["tr", "Türkiye", "tr-TR", "Europe/Istanbul"],
  ["ae", "United Arab Emirates", "ar-AE", "Asia/Dubai"],
  ["gb", "United Kingdom", "en-GB", "Europe/London"],
  ["us-ca", "US · California", "en-US", "America/Los_Angeles"],
  ["us-co", "US · Colorado", "en-US", "America/Denver"],
  ["vn", "Vietnam", "vi-VN", "Asia/Ho_Chi_Minh"],
].map(([id, label, locale, timezoneId]) => [id, { id, label, locale, timezoneId }]));

export function profileHeaders(profile) {
  if (!profile) return {};
  return {
    "accept-language": profile.locale + ", " + profile.locale.split("-")[0] + ";q=0.9",
    ...(profile.gpc ? { "sec-gpc": "1" } : {}),
  };
}
