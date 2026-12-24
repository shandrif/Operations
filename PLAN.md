# HM Operations Platform — Plan

## 1. What we are building

Half Million's departments (Roastery, Maintenance, and more to come) run their
daily work in Excel files that are shared around. We will move that work into
one web application:

- **One account per department.** Each department logs in and does the same
  work it does today in Excel, through screens built around its own workflow
  (forms, lists, statuses), not a generic spreadsheet.
- **Departments are added one at a time.** For each one, you give us the
  current Excel sheet(s) and source data; we turn them into that department's
  module and import the historical data so nothing is lost.
- **Each department has its own dashboard and its own Export to Excel.**
- **Admin sees everything.** Every department's data, a cross-department
  dashboard, and full exports in a clean HM-branded Excel format.
- **Later:** an AI assistant (for admin, and possibly every user) that reads
  all the data and answers "what do I need to know", plus email through the
  Brevo API (alerts, daily or weekly summaries).

## 2. How it will be built

Everything runs on the existing Cloudflare account, the same place the other HM
tools (variance tracker, wtracker and others) already run.

| Part | Technology | Why |
|---|---|---|
| Web app (frontend) | React + Vite + TypeScript | Fast, rich forms and dashboards |
| API (backend) | Cloudflare Worker (Hono framework) | Serves the app and the API from one deployment |
| Database | Cloudflare **D1** (SQLite) | Relational data with real columns, which reporting and AI need |
| Sessions, settings, cache | Cloudflare **KV** | Fast logins and settings lookups |
| File attachments (photos, invoices) | Cloudflare **R2** | Needs to be enabled in the dashboard first (see §6) |
| Excel export and import | ExcelJS | Styled, branded .xlsx files (logo, colours, frozen headers, number formats) |
| Charts | Recharts | Department and admin dashboards |
| Email (later) | Brevo API from the Worker | Key stored as a Worker secret |
| AI (later) | LLM API called from the Worker, reading D1 | Answers questions using live data |

### Architecture

```
Browser (React app, HM theme)
        │  HTTPS
        ▼
Cloudflare Worker  ── auth, roles, API, Excel export
   │        │        │
   D1       KV       R2 (attachments)
 (data)  (sessions)
   │
   └── later: AI assistant + Brevo email jobs (Cron Triggers)
```

### Data design

- **Shared core tables:** `users`, `departments`, `roles`, `audit_log` (who
  changed what and when), `attachments`.
- **Department tables:** each department gets its own tables, designed from its
  Excel sheets (for example `roastery_batches`, `roastery_green_stock`,
  `maintenance_tickets`, `maintenance_assets`). Proper columns and types
  rather than free-form blobs, so dashboards, admin reports and the AI can
  query the data reliably.
- Every record stores `department_id`, `created_by`, `created_at` and
  `updated_at`, and every change is written to `audit_log`.

### Access and roles

| Role | Can do |
|---|---|
| **Admin** | Sees every department and all data, manages departments and users, exports everything |
| **Department manager** | One account per department; does that department's work, with its own dashboard and export |
| **Roastery staff** | Opens and edits only the tabs the admin ticks; no dashboard, full export or activity log |

The API enforces these rules on every request, not only the UI. Login is built
into the app: email and password (hashed with PBKDF2), sessions in KV, a
temporary password that must be changed at first sign-in, and a lock-out after
10 failed attempts in 15 minutes.

## 3. How each department gets added (repeatable process)

1. **You provide** the Excel file(s), a short description of who fills it in
   and when, and what they look at or report on.
2. **We analyse** the sheets: columns, formulas, lookups, statuses,
   calculations and which tabs feed which reports.
3. **We propose the module:** data tables, entry forms, list views, dashboard
   KPIs and the export layout. You approve it.
4. **We build** the module, then import the historical Excel data and check it
   against the original totals.
5. **The department tests it** alongside Excel for a short period, then
   switches over.

## 4. Phases

| Phase | Scope |
|---|---|
| **0. Foundation** | Project setup, D1, KV, Worker deploy, HM theme, login, roles, admin shell, user and department management, audit log, export framework |
| **1. First department** (for example Roastery) | First real module, built from your Excel |
| **2. Next departments** (Maintenance and others) | One at a time, using the process in §3 |
| **3. Admin dashboard** | Cross-department KPIs, full branded exports |
| **4. Email (Brevo)** | Notifications, scheduled summaries, alerts |
| **5. AI assistant** | Admin and user Q&A over all department data, proactive insights |

## 5. HM brand theme

The base comes from the existing HM style: beige background, ½M logo, tan
accent and teal highlights, Frutiger LT typography (or a web-safe fallback).
The same palette is used in the app and in the Excel exports (header row
colours, logo in the export header).

**Needed from you:** the logo files (SVG or PNG) and exact hex colours, if
you have a brand guide.

## 6. Cloudflare access check (verified 2026-12-15)

The session has a Cloudflare API token for the account
(subdomain `shandriff.workers.dev`, zone `hmreport.com`).

| Service | Read access | Notes |
|---|---|---|
| Workers | ✅ | 9 existing Workers |
| D1 | ✅ | 3 existing databases (`wtracker-db`, `hm-variance-db`, `stark-todo-db`) |
| KV | ✅ | No namespaces yet |
| Pages | ✅ | Not needed: the Worker serves the frontend |
| Zones / DNS | ✅ | `hmreport.com`, which could host for example `ops.hmreport.com` |
| R2 | ❌ | **Not enabled.** Enable it in Dashboard → R2 (needed for attachments) |
| Write / deploy | ⚠️ Not yet confirmed | The token can't list its own permissions; confirm with a test create and delete |

Token permissions needed: Workers Scripts **Edit**, D1 **Edit**, Workers KV
Storage **Edit**, Workers R2 Storage **Edit**, and (for a custom domain)
Zone DNS **Edit** and Workers Routes **Edit**.

The new app will use its own resources (`hm-ops` Worker, `hm-ops-db` D1,
`hm-ops-kv` KV) and will not touch the existing tools.

## 7. Decisions

| Topic | Decision |
|---|---|
| First department | Roastery |
| Brand | HM presentation style: beige `F5EDE3`, ink `1D1B17`, tan `D4B38B`, teal `84C6B2`, Frutiger LT Arabic |
| Address | `ops.hmreport.com` |
| Language | English |
| Login | Built into the app (email and password) |
| Devices | Mainly laptop or PC, also phone, so the layout is responsive |
| Accounts | Admin, one manager account per department, and Roastery staff limited to their tabs |

## 8. Status

- ✅ **Phase 0 (Foundation) is live at https://ops.hmreport.com**: login, admin
  overview, department and user management, activity log, HM-branded Excel
  exports, and the Roastery placeholder.
- ⏳ **Phase 1 (Roastery)** is waiting for the Roastery Excel files.
- R2 (attachments) is still not enabled. It is needed only once a department
  stores photos or files.
