# Scale-up Jobs

A self-updating job board of UK roles at Home Office **Scale-up route** visa sponsors, scored against my CV (games, tech art, design, software, graduate/junior roles).

- **App:** `https://<your-username>.github.io/scaleup-jobs/` (installable on Android: open in Chrome → ⋮ → *Add to Home screen* / *Install app*)
- **Data:** refreshed daily at 06:17 UTC by GitHub Actions (`.github/workflows/update.yml`)

## What the daily job does

1. Finds the latest *Register of licensed sponsors: workers* CSV on GOV.UK and flags Scale-up sponsors that are new or have left the register.
2. Pulls UK roles from each mapped sponsor's job board (Greenhouse, Ashby, Workable, Teamtailor, Recruitee, Pinpoint, SmartRecruiters, Revolut's careers site via headless Chromium, and two custom pages), in batches of 10 with 5–10 s delays.
3. Scores roles (CV fit, seniority, permit signal), de-duplicates by job ID, tracks when each role was first seen, and keeps the last known roles for any board that fails.
4. Commits `docs/data/jobs.json`, `sponsors.json` and `meta.json`, which GitHub Pages serves to the app.

## Setup (once)

1. Create a **public** repo called `scaleup-jobs` and push this folder to it.
2. *Settings → Pages*: Source = **Deploy from a branch**, Branch = `main`, Folder = `/docs`.
3. *Settings → Actions → General*: Workflow permissions = **Read and write**.
4. *Actions → Update jobs → Run workflow* to run it straight away.

## Run locally

```bash
pip install playwright && python -m playwright install chromium
python scraper/update.py
python -m http.server -d docs 8000
```

## Changing what it tracks

- Sponsors and their boards: `SOURCES` in `scraper/scrape.py`
- CV keywords and seniority rules: `CV_KEYWORDS`, `JUNIOR`, `SENIOR` in `scraper/scrape.py`
- Sponsor list shown in the app: `scraper/sponsors_base.csv`

Saved and applied roles in the app are stored on the device only.
