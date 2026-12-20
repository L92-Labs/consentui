# Markets and analytics

Open **Overview → Markets and analytics**. Select a project. The map always simulates its current published configuration. Changing the analytics revision only changes the report. The sample uses the existing illustrative overview rows.

## Reading the report

Owners can compare retained decisions across revisions over the last 30 UTC dates, including today. Other roles see current overview totals. Decision counts include repeats. An optional grant means at least one purpose was granted. A refusal means none were granted. Full acceptance requires the stored Accepted outcome. Older records without an outcome cannot establish full acceptance.

- **Weekly changes** compare the last seven complete UTC days with the preceding seven. Volume changes of at least 50% trigger a flag when the prior week has 20 or more records. The choice mix flag requires at least 30 decisions each week and a shift of at least 15 percentage points in either direction. Both flags are operational prompts. Check publication timing, control accessibility, traffic, installation and retention.
- **Language, device and country** show separate totals and weekly grant shares. Each weekly comparison requires ten records per week for that value and revision. A dash indicates insufficient coverage. The API omits weekly figures below the threshold. Small 30-day counts remain visible to owners. Treat screenshots and exports as sensitive. Device and country require their respective reporting settings. Missing values stay missing.
- **Before and after publication** compares equal windows of up to seven complete UTC days from the adjacent revisions. The publication day, today and known days outside either revision are excluded. New publication dates come from the history write. Older dates remain unknown and the report flags uncertain baseline coverage. Zero may mean inactivity, missing events or expired receipts. A change alone cannot establish what caused it.

## Optional display counts and layout experiments

Enable `reportFunnel` to count initial displays and first answers. Add `experiment` for a random panel or bar assignment on each load. The hosted SDK then includes the layout and, for answers, the category `granted` or `refused` in the existing counter request. No extra request, storage key, visitor identifier or event log is added. Preview mode skips reporting. Older clients contribute to overall counters only. A/B decisions in signed receipts remain available independently when experiments are enabled.

The server stores aggregate counters by project, current revision and layout. Publishing resets counters. Deleting the project removes them. Counters never join to receipts. They span the current revision since reporting began, while the decision table uses 30 days of retained records and includes repeat choices. Display and answer events can arrive out of order, repeat or be lost. Coverage may differ across clients. Avoid using the counters to infer unique visitors or abandonments.

The primary comparison is the answer rate for bar minus panel, in percentage points. Grants and refusals have equal weight as answers. Each layout needs at least 100 displays, ten answers and ten unanswered displays, with each layout receiving 40–60% of displays. Inconsistent counts suppress the estimate. The approximate 95% interval combines Wilson score bounds using the Newcombe difference method. It assumes independent observations and a fixed analysis point. Repeat visitors, delivery differences and repeated checks can distort the interval. Choose a review date in advance and check accessibility and both outcomes before changing a design. ConsentUI never automatically promotes a layout.

## Migration

The local server applies `server/metrics17.sql` at startup. For D1, apply it after `server/upgrade-13.sql` and before deploying the updated Worker. Reapplying the migration preserves counts. Check `/api/health` after deployment. Historical publication dates and past exposures cannot be reconstructed.

## Policy explorer

Click a country or select a code for keyboard access, small markets and subdivisions. The selector includes map codes, template codes and configured overrides. Exact subdivision precedes country, then base. Simulate GPC to check marketing suppression. The gap list counts template codes falling through to base. Country shading does not represent subdivision overrides. Recommendations use the bundled market catalog. Regulator bulletins open the workspace's existing public feed when available. Neither routing nor the feed determines legal compliance.

[World geometry](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_admin_0_countries.geojson) comes from Natural Earth Admin 0 Countries at 1:110m, [public domain](https://www.naturalearthdata.com/about/terms-of-use/). The local module contains 175 two-letter ISO_A2_EH entries projected as x = 3 × (longitude + 180), y = 3 × (90 − latitude), rounded to tenths. Features without a two-letter code (Northern Cyprus and Somaliland) are omitted. Boundaries are generalized and unsuitable for jurisdiction decisions. No runtime map service is used.

## Verification

Run `npx playwright test tests/insights16.spec.js tests/metrics17.spec.js --output=.wrangler/metrics17` after building the dashboard assets. Tests cover owner scoping, authentication, revision isolation, optional counters, independent aggregates, map routing, GPC, anomaly detection, exposure opt-in, revision resets, confidence safeguards, weekly thresholds and publication windows.
