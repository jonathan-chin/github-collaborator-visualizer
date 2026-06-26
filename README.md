# GitHub Contribution Visualizer

A pure client-side web app (Vite + React + Material UI) that takes a public GitHub
repository and visualizes each contributor's share of the work — as a pie chart,
cumulative line graph, treemap, and activity calendar, plus a sortable table.

Everything runs in the browser; the only network calls are to GitHub's public REST
API. There is no backend.

## Features

- Measure contributions by **commits, lines added, lines removed, total churn, or net lines**.
- Filter by **date range** and by a **specific contributor**.
- Optional GitHub token (stored only in `localStorage`) raises the API rate limit
  from 60 to 5,000 requests/hour.
- Deep-link a repo with `?repo=owner/name`.

> Line counts come from GitHub's contributor-stats API, which counts every changed
> line — it can't distinguish substantive edits from trivial ones (for example,
> whitespace-only reformatting).

## Develop

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # outputs to dist/
npm run preview  # serve the production build locally
```

## Deploy to GitHub Pages

This repo ships a GitHub Actions workflow ([.github/workflows/deploy.yml](.github/workflows/deploy.yml))
that builds the app and publishes `dist/` to GitHub Pages on every push to `main`.

One-time setup:

1. Push this repository to GitHub.
2. In the repo, go to **Settings → Pages → Build and deployment** and set
   **Source** to **GitHub Actions**.
3. Push to `main` (or run the workflow manually from the **Actions** tab). The site
   publishes to `https://<user>.github.io/<repo>/`.

The Vite config uses `base: "./"`, so the build works under any repo subpath without
further configuration.
