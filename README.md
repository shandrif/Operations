# HM Operations

Half Million's operations web app: every department works in it instead of shared
Excel files, and the admin sees all departments. See [PLAN.md](PLAN.md) for the plan.

Live at **https://ops.hmreport.com**. It runs on Cloudflare Workers, with D1 for data
and KV for sessions.

## Layout

| Path | What |
|---|---|
| `worker/` | API (Hono): auth, departments, users, activity log; `roastery.ts` and `roastery-calc.ts` (formulas, with tests) |
| `src/` | Vue 3 + Tailwind v4 app: `pages/` (screens), `departments/` (one module per department), `excel.ts` (branded export) |
| `migrations/` | D1 schema migrations |
| `scripts/create-admin.mjs` | Creates an admin with a temporary password |
| `scripts/import_inventory.mjs` | Loads the AI Inventory V2 artifact: its model snapshot (for KV) and the team's documents (SQL for `inv_docs`) |
| `scripts/vendor_inventory_engine.mjs` | Wraps the artifact's app code as `src/departments/inventory/engine/artifact.js`, the engine the Inventory screens run |
| `scripts/import_roastery.py` | Turns the roastery's Excel files into SQL that loads all history (rerunnable; replaces roastery data) |

## Commands

Wrangler needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` set.

```bash
npm install
npm run db:migrate:local                                                          # local database
node scripts/create-admin.mjs --email you@example.com --name "You" --local        # local admin
npm run dev                                                                       # http://localhost:8787
npm run typecheck
npm test                                                                          # formula tests
npm run db:migrate                                                                # live database
npm run deploy                                                                    # build and deploy
```

## Roastery history import

```bash
python3 -I scripts/import_roastery.py --production Roastery_Production_Template.xlsx \
  --weekly Coffee_weekly_production_batches_SOH.xlsx --daily Daily_Roasting_Report.xlsx --out roastery.sql
npx wrangler d1 execute hm-ops-db --remote --file roastery.sql
```

## Inventory

The Inventory screens run the AI Inventory V2 artifact's own engine (`src/departments/inventory/engine/artifact.js`,
generated, never edited by hand) in the browser, on the model snapshot in KV (`inventory:data`) and the team's
documents in D1 (`inv_docs`: uploads, settings, delivery plans, decisions). Every save is written to the audit log.

Loading the artifact (once; `art.html` is the artifact's page, `docs.json` its database as `{"<collection>": {"<id>": data}}`):

```bash
node scripts/import_inventory.mjs --html art.html --docs docs.json --data inventory-data.json --sql inventory.sql
npx wrangler kv key put --binding KV inventory:data --path inventory-data.json --remote
npx wrangler d1 execute hm-ops-db --remote --file inventory.sql
```

A new version of the artifact's code: save its last `<script>` as a file, then
`node scripts/vendor_inventory_engine.mjs artifact-app.js > src/departments/inventory/engine/artifact.js`.

## Procurement

Each week Procurement uploads Oracle's Pending PRs and Pending POs exports (.xlsx) under Uploads. The dashboard shows the
latest report of each and compares it with the one before. Once a week the upload also asks for supplier meetings; the notes
are stored as the editor's document, limited to the toolbar's formatting by `worker/meetings.ts`. The rules (columns, days waiting, SAR rates) are in
`worker/procurement-calc.ts`, with tests.

## Adding a department module

1. Add a migration in `migrations/` with the department's tables, and its API routes in `worker/`.
2. Create `src/departments/<slug>/` with its `Home` screen and `exportSheets`.
3. Register it in `src/departments/index.ts` under the department's slug.
