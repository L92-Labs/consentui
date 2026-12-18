# Regional notices in ConsentUI 1.2

The 29 templates cover 75 country and subdivision codes. France has a separate template within the EEA. Canada includes additional provincial overrides. California has a dedicated template. Another 19 US states share an editable baseline.

**Scope** — These are technical starting points for an opt-in banner. They do not certify compliance or decide whether a law applies. Review each deployment with local counsel and native speakers. A visitor's network location can be inaccurate. A publisher may have obligations outside the visitor's location.

## Publish a regional notice

1. Choose the purposes and consent lifetime for your site. Under **Regional overrides**, select **Use all market templates**. This copies the current settings into the rules. The templates never preselect optional tracking.
2. Pick a market, add a localized disclosure and privacy link, then select **Apply selected market**. This replaces the selected market's rule with the current form values. Review the JSON before publishing. Split a multi-country rule to localize individual countries. Set a rule's `locale` to `auto` for browser preference. Supply your own translated disclosures. UI translations do not translate publisher text.
3. Preview each target code. Save a draft, then test on a separate staging origin. Verify rejection, analytics only, acceptance, withdrawal, a changed region, GPC and a blocked consent script.
4. Publish and install the snippet. Update the monitoring key after each revision. Verify actual requests and storage alongside signed records.

### Coverage and review checklist

| Market | Routing | Review before deployment |
|---|---|---|
| EU / EEA | AT BE BG HR CY CZ DK EE FI DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO, plus FR below | Review each national implementation, purposes, exceptions, proof and withdrawal. [GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng/) · [ePrivacy](https://eur-lex.europa.eu/eli/dir/2002/58/oj/eng) |
| France | FR | Check the relative visibility and ease of accepting and refusing, plus renewal and tracker exemptions. [CNIL guidance](https://cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/FAQ) |
| Taiwan | TW | Include the controller, purposes, categories, recipients, duration, geography, rights and consequences of refusal in the notice and linked policy. [PDPA](https://law.pdpc.gov.tw/LawContent.aspx?id=FL010627&media=print) |
| California | US-CA | Review sale and sharing, statutory links, GPC and downstream propagation. [California Attorney General](https://oag.ca.gov/privacy/ccpa) |
| United Kingdom | GB | Assess storage and access, purposes, exceptions and withdrawal. [ICO guidance](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guide-to-pecr/cookies-and-similar-technologies/) |
| South Korea | KR | Review optional processing and international transfers separately, including any additional consent flow. [PIPC](https://pipc.go.kr/eng/user/ltn/new/noticeDetail.do?bbsId=BBSMSTR_000000000001&nttId=2771) |
| Canada | CA, CA-QC, CA-AB, CA-BC | Review provincial scope, meaningful consent, Québec language and profiling requirements. [OPC consent guide](https://www.priv.gc.ca/en/privacy-topics/privacy-for-businesses/appropriate-handling-of-personal-information/collecting-personal-information-and-consent/consent/gl_omc_201805/) · [Provincial laws](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/r_o_p/prov-pipeda/) |
| Brazil | BR | Document each purpose and legal basis. Check disclosure and refusal paths. [ANPD cookie guide](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf) |
| Japan | JP | Review data linkage, foreign recipients and third-party provision. [PPC guidance](https://www.ppc.go.jp/personalinfo/faq/APPI_QA/) |
| Singapore | SG | Explain purposes, withdrawal options and contact channels. [PDPC guidance](https://www.pdpc.gov.sg/-/media/Files/PDPC/PDF-Files/Advisory-Guidelines/AG-on-Key-Concepts/Advisory-Guidelines-on-Key-Concepts-in-the-PDPA-17-May-2022.pdf) |

## Routing contract

The Worker reads Cloudflare country and subdivision metadata. Node defaults to the base notice. In a private deployment behind a trusted reverse proxy, set `TRUST_REGION_HEADER=true` only if the proxy replaces `X-ConsentUI-Region` and direct access is blocked. Use uppercase ISO codes such as `CA-QC`. For a client-only deployment call `resolvePolicy(config, region)` and merge its result into the notice options. Include the effective rule in your storage version when self-managing consent.

Exact subdivision wins, then country, then default. Unknown or malformed codes fall back to the base notice. Duplicate codes retain the first rule on save. A changed rule index or revision invalidates an existing connected decision. Receipts contain an effective policy version, language, GPC status and configuration digest. Although the raw location is omitted, policy versions and languages can suggest a region.

GPC blocks the marketing purpose across regions. US subdivisions display an additional sale and sharing opt-out in notices with marketing enabled. The control turns off marketing and leaves existing unrelated choices unchanged. Map every relevant data flow, including any signals sent by analytics vendors. Implement any required permanent footer link, rights requests, identity propagation, transfer consents and downstream suppression outside the banner. Independent scripts and server-side forwarding cannot be controlled by browser preferences alone.

## Catalogue 2026.12

These review prompts help route notices. No automatic exemptions. US subdivisions display a sale and sharing opt-out when marketing is enabled. The US group shares one baseline. Split it for state-specific language. Browser fallback can be English. Verify translations, ages, rights, effective dates and actual processing before publishing.

- [Australia](https://www.oaic.gov.au/privacy/australian-privacy-principles)
- [New Zealand](https://www.privacy.org.nz/resources-and-learning/knowledge-base/view/376/)
- [India](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf)
- [China](https://wb.flk.npc.gov.cn/flfg/PDF/f67af9f12e1b4c83a998cf5a876ce0e4.pdf)
- [Hong Kong](https://www.pcpd.org.hk/english/resources_centre/publications/files/guidance_ethical_e.pdf)
- [Thailand](https://gppc.pdpc.or.th/)
- [Indonesia](https://peraturan.bpk.go.id/Details/229798/uu-no-27-tahun-2022)
- [Malaysia](https://www.pdp.gov.my/en/akta/pdp-act-2010-en/)
- [Philippines](https://privacy.gov.ph/data-privacy-act/)
- [Vietnam](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/12/luat39.signed.pdf)
- [South Africa](https://inforegulator.org.za/acts/)
- [Switzerland](https://www.edoeb.admin.ch/en/faq-data-protection)
- [Türkiye](https://www.kvkk.gov.tr/Icerik/6649/Personal-Data-Protection-Law)
- [UAE](https://u.ae/en/about-the-uae/digital-uae/data/data-protection-laws)
- [Mexico](https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf)
- [US states](https://www.iapp.org/resources/article/us-state-privacy-legislation-tracker)
