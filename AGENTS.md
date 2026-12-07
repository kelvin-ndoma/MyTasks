<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Client Desk conventions

- Money is stored as integer minor units; use `src/lib/money.ts` (decimal.js) for any arithmetic, FX or percentages.
- Business dates are `YYYY-MM-DD` strings in Africa/Nairobi; use `src/lib/dates.ts`.
- Every service function takes `ownerId` first and must filter by it. Server Actions go through `act()` in `src/lib/actions.ts`; Route Handlers through `withOwner()` in `src/lib/api.ts`.
- Tax rules live only in `src/lib/tax/rules-catalog.ts`. Never edit a published version; add a new version and update `docs/TAX_RULES.md`.
- Never log record contents or credentials — log error names only.
- Run `npm run check` before finishing work; `npm run e2e` for UI changes.
