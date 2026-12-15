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

## Adding a department module

1. Add a migration in `migrations/` with the department's tables, and its API routes in `worker/`.
2. Create `src/departments/<slug>/` with its `Home` screen and `exportSheets`.
3. Register it in `src/departments/index.ts` under the department's slug.
