# International notice review · 1.7

## Review wording

In **Privacy center, translations and reporting → Notice translations**, choose the source language and enter the heading and introduction. Under **Translate custom wording**, choose a different target. **Generate translation** uses the browser translator where available. The browser may download a language pack. **Draft manually** starts with the existing target copy or built-in defaults. Defaults do not translate your custom wording.

Ask a fluent reviewer to edit both suggested fields, then select **Apply to editor**. Changing the source or target discards the pending suggestion. Replacing saved target copy requires confirmation. Review vendor text, transfer destinations, age prompts, English-only controls and linked policies separately. Arabic and Hebrew wording still needs native-speaker validation for your audience.

## Preview and compare

Open **Compare** and choose **Draft preview** to isolate the draft. Switch languages and regions, open **Show choices**, then select mobile, tablet and desktop widths. Clear **Draft preview** to compare revisions. **Use configured language** restores each revision’s routing. Language overrides and simulated GPC stay in the preview. Check mixed-script names, punctuation, wrapping, focus order and the visibility of refusal actions on a staging site too.

In **Markets and analytics → Policy explorer**, select a country or subdivision. Check whether it inherits a country rule or the base notice. Use **Regional overrides** to split a rule when language, disclosures, expiry or purposes differ. For example, compare CA-QC with CA and US-CA with US. Review the [market catalogue](MARKETS.md) before changing a rule.

Enable **Simulate GPC** in Compare. With marketing configured, its choice should lock while unrelated choices remain available. A browser GPC signal stays active. Verify actual requests, independent tags, server forwarding and withdrawal separately. The explorer models policy outcomes only.

## Regulatory review

Check the dashboard’s regulator news and source dates. Follow [EDPB updates](https://www.edpb.europa.eu/news_en) and [California Attorney General guidance](https://oag.ca.gov/privacy/ccpa) directly when feeds are unavailable. Record scope, reviewer and decision before publication. Templates and news do not establish legal compliance or automatically change rules.

Already using a registered CMP? Follow [the read-only connector instructions](TCF.md#using-a-clients-existing-cmp-in-15) in Install. Keep the provider as the sole source of TCF signals. Review [IAB Europe registration](https://iabeurope.eu/join-the-tcf/) separately.

## Country evidence report · 2.0 alpha.3

Under **Markets and analytics**, choose a revision and open **Country evidence report**. It uses only recorded country and language aggregates and the project configuration. Missing data is never inferred.

- **Countries** lists decisions, any-grant rate and whether each country reaches 10 decisions. Rows below 10 decisions get no rate-based suggestion.
- **Review suggestions** flags countries whose any-grant rate differs by 15 points or more from the overall rate, countries that inherit the base notice, and catalogue locales without custom wording. Catalogue review notes are quoted from the [market catalogue](MARKETS.md).
- **Regional comparison** groups countries by catalogue market.
- **Languages without custom wording** lists recorded non-English languages that fall back to default wording. **Draft translation** opens **Notice translations** with that target selected. Drafting, review and **Apply to editor** stay manual.
- **GPC and retention** restates your configured purposes and choice expiry for review.

Suggestions are prompts for review. They are not legal advice and change no rule, wording or publication.
