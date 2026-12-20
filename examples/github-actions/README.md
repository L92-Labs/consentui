# Consent regression in GitHub Actions

1. Copy `consent-regression.yml` into `.github/workflows/` and set `SITE_URL` to a preview or staging origin you operate.
2. Commit a baseline once: `npx consentui scan https://staging.example.org --discover --max-pages 10 --output consent-baseline.json`.
3. Each pull request rescans and compares. `consentui scan` exits non-zero when findings need review (new vendors, pre-choice trackers), so the job fails.

The workflow uses `contents: read` only, needs no secrets and never publishes or deploys. A passing scan is a technical signal, not legal advice.
