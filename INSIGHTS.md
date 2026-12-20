# Markets and analytics

Open **Overview → Markets and analytics**. Select a project. The map always simulates its current published configuration. Changing the analytics revision only changes the report. The sample uses the existing illustrative overview rows.

## Reading the report

- Owners can compare retained decisions across revisions over the last 30 UTC dates, including today. Other roles see the current overview totals. The weekly comparison excludes today. A volume change of at least 50% triggers a flag when the previous complete seven-day window has at least 20 records. This is an operational threshold, not a statistical test. Check publication timing, retention and installation before interpreting drops.
- Day coverage counts dates with at least one retained record. A zero can represent inactivity, expiration, or dates outside a revision's lifetime. Decision counts include repeat choices. Any grant means at least one optional purpose. Full acceptance requires the stored Accepted outcome. Older records without an outcome cannot establish full acceptance.
- The separate notice funnel uses existing optional shown and answered counters since publication. These reset on revision changes. Signals can arrive independently or be lost. The ratio can exceed 100%. Do not combine these counters with the 30-day decision totals to infer abandonment.
- Compare panel and bar for the same revision using recorded variants only. Exposure counts by variant are unavailable. Differences among recorded decisions cannot establish a winning design. Review refusals and accessibility alongside grants.
- Language, device and country show their own coverage. Missing values stay missing. Country is never inferred from language or routing. The owner endpoint groups each dimension independently, omits receipt identifiers and signatures, and adds no tracking. Small counts remain visible to owners. Treat exports and screenshots as sensitive.

## Policy explorer

Click a country or select a code for keyboard access, small markets and subdivisions. The selector includes map codes, template codes and configured overrides. Exact subdivision precedes country, then base. Simulate GPC to check marketing suppression. The gap list counts template codes falling through to base. Country shading does not represent subdivision overrides. Recommendations use the bundled market catalog. Regulator bulletins open the workspace's existing public feed when available. Neither routing nor the feed determines legal compliance.

[World geometry](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_admin_0_countries.geojson) comes from Natural Earth Admin 0 Countries at 1:110m, [public domain](https://www.naturalearthdata.com/about/terms-of-use/). The local module contains 175 two-letter ISO_A2_EH entries projected as x = 3 × (longitude + 180), y = 3 × (90 − latitude), rounded to tenths. Features without a two-letter code (Northern Cyprus and Somaliland) are omitted. Boundaries are generalized and unsuitable for jurisdiction decisions. No runtime map service is used.

## Verification

Run `npx playwright test tests/insights16.spec.js --output=.wrangler/insights16` after building the dashboard assets. Tests cover owner scoping, authentication, revision isolation, optional counters, independent aggregates, map routing, GPC and anomaly detection.
