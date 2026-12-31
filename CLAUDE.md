# HM Operations — working rules

## Skills (always, for any work on the site)
Use these four skills whenever building or changing the site:
- `superpowers:superpowers`: plan, tests first, verify before calling anything done
- `karpathy-guidelines:karpathy-guidelines`: simplest change, nothing speculative, surgical edits
- `unslop:unslop`: deliberate spacing, colour, type and copy; quiet chrome, one rich moment per screen
- `inspira-ui:inspira-ui`: Vue animated components, used sparingly (number tweens, one entrance)

## Product rules
- The owner builds the app for departments and does not know their workflows. Questions about how a
  department works go to that department; default to copying what their Excel files do today.
- Roles: Admin (sees everything), one Manager account per department, and Staff accounts in the Roastery that
  only open the tabs the admin ticks (`users.sections`, rules in `worker/access.ts`).
- Brand: HM colours (beige F5EDE3, ink 1D1B17, tan D4B38B, teal 84C6B2, red C2564A, deep teal 2B8A74),
  Frutiger LT Arabic first in the font stack. English only.
- Every change to department data is written to `audit_log`.

## Shipping
- Every update goes into `main` without asking: merge the latest `main` (and any branch the live site runs) into
  your work, test, push to `main`, then deploy from what is on `main`. Never deploy code that is not on `main`.

## Stack
Cloudflare Worker (Hono) + D1 + KV, Vue 3 + Tailwind v4 frontend, served from the Worker at ops.hmreport.com.
See README.md for commands.
