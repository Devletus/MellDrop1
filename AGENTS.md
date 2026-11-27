# MELLDROP architecture

- `public/` is the static site and has no frontend build step. `index.html` contains the shared layout, `styles.css` defines the responsive game UI, and `app.js` handles view state and the Telegram SDK. `catalog.js` is the shared reward catalog and drop rates.
- `netlify/server/index.mjs` handles `/api/session` and `/api/claim` on the Netlify Server. `telegram.mjs` verifies Telegram's signed launch data against the configured bot ID. Do not trust browser-provided Telegram user IDs or unsigned referral parameters.
- `db/schema.ts` defines players and claims; Drizzle's Netlify Database adapter is in `db/index.ts`. Generate and commit a migration with `npm run db:generate -- --name <name>` when changing the schema.
- Keep checks that control daily eligibility, bonus credits, and referral qualification on the server. Daily claims are unique per player and UTC day. Award and consume bonus credits atomically, and keep browser guest accounts isolated from Telegram accounts.
- Use ESM, keep accessible native controls and reduced-motion behavior, and serve illustration assets from `public/img/` through the Netlify Image CDN.
