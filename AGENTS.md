# Repository Guidelines

## Project Structure & Module Organization

SMOTI Quaraí is an offline-first web app for municipal lighting. `src/server.js` serves the Express API and static app. `src/db.js` handles PostgreSQL and the local JSON fallback, and `src/live-team.js` manages presence and GPS events. `public/` contains the browser JavaScript, HTML, CSS, Leaflet map, service worker, and icons. `tests/` contains regression tests. `scripts/` holds OpenStreetMap data utilities, and `render.yaml` describes deployment.

## Build, Test, and Development Commands

- `npm ci` installs dependencies from `package-lock.json`.
- `npm start` runs the app at `http://localhost:3000` by default. `npm run dev` restarts the server when watched files change.
- `npm test` runs the Node test suite. Express serves the frontend directly, with no separate build step.

For a fresh database, set `SMOTI_BOOTSTRAP_PASSWORD` before starting. Unset `DATABASE_URL` to use the local JSON fallback. Production requires `JWT_SECRET`. Keep credentials, local databases, and generated verification artifacts out of commits.

Production is [SMOTI Quaraí on Render](https://smoti-iluminacao-quarai.onrender.com/) on the free web service plan. Render deploys automatically from the GitHub `master` branch. Treat a push to `master` as a production release and complete local verification before pushing. Keep production data in PostgreSQL because the free web service filesystem is ephemeral.

## Coding Style & Naming Conventions

Use two-space indentation, single-quoted JavaScript strings, semicolons, and `camelCase` for variables and functions. Follow the existing CommonJS style in `src/` and keep browser code compatible with the script tags in `public/index.html`. Use kebab-case for CSS classes and reuse theme variables in `public/styles.css`. Keep user-facing text in Brazilian Portuguese. The repository has no configured linter or formatter.

## Testing Guidelines

Name tests `tests/<feature>.test.cjs` and use `node:test` with `node:assert/strict`. Use isolated fixtures for changes to ticket transitions, offline synchronization, and live presence. For interface changes, run `banca-selo-design` on affected screens before delivery. Check touch, keyboard, and desktop layouts, and include before-and-after captures and the score table with all applicable scores at 8 or higher.

Keep material quantities editable by keyboard and touch. Preserve decimal steps and native number validation when styling quantity controls. In Relatórios, keep cards compact and put secondary fields in “Dados e materiais.” Check long addresses and material names at 320 px.

Use system fonts so the app can render offline without downloading fonts. Keep the Leaflet assets out of the initial login and let users load the map on demand when the browser reports data saver or a 2G connection.

Represent a lighting street once in the map and catalog, with an optional surveyed pole count. Imported street coordinates are geographic references and a missing count means the street still needs survey. Keep calls independently georeferenced. Use at most the first precise repair fix from an assigned technician to adjust a nearby linked street anchor. Use the municipal coat of arms from the locally cached asset, and Google Maps as an external visual reference.

Search the municipal map by street, road or locality. Keep assets and active tickets together in the overview. In dedicated views, show only the selected assets or ticket statuses. Use solid blue circles for counted roads and orange circles with a dashed outline for roads awaiting survey. Use Google Maps links for visual lookup, and use municipal records for the pole count.

Show only the technician's own presence in a technician session and all connected technicians in a management session. Keep the account that accepted a ticket separate from the recorded repair performer when the chief completes a ticket they accepted.

Expose browser installation on the sign-in page and authenticated header. Keep the existing session token across launches in the same browser profile and never persist the password.

For mobile regressions, use the `webapp-testing` skill with Playwright. Cover the available Chromium and WebKit mobile profiles in portrait and landscape, a Firefox touch profile, and reflow at 320 px. Verify login, tab navigation, ticket creation and sync offline, and the live map and GPS when the app goes into the background and returns. Compare uncached login transfer size and LCP on simulated slow 4G, 3G, and 2G. Report emulation separately from measurements on physical devices, including battery consumption.

## Commit & Pull Request Guidelines

Use concise Conventional Commit subjects in Portuguese, such as `feat: mostra equipe ao vivo no mapa`. Keep each commit focused. In pull requests, summarize the behavior change and verification, link a relevant issue when available, and attach screenshots for interface changes.

When publication is requested, commit and push the verified changes without asking for a separate confirmation. Required environment approvals still apply.
