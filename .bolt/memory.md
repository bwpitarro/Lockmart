# Project memory

## Product intent & audience

- **LockMart** — subscription-based sports pick and handicapping marketplace; two-sided: creators (handicappers) and subscribers.
- Core: user profiles, automated pick tracking/grading, creator fund, state-level eligibility controls (18+).
- Business model (fixed, do not change): $10/10 credits, $25/25 credits, $0.50 flat creator earning per successful pick unlock, Stripe fees deducted first then 80/20 creator/LockMart on net monthly subscription revenue, existing Creator Fund calculation and withdrawal rules, no auto monthly creator payouts, existing state restrictions.
- Prohibited: paid creator tiers, referral commissions (attribution is measurement-only), wagering, social/chat/leagues features, any new monetization models, no ad-platform integrations (campaign budgets are tracking-only).

## Brand personality & voice

- Trustworthy, data-forward, competitive-sports energy; honest/transparent (label stale/cached/estimated data; no manipulative notifications or inflated performance claims).
- Creator stats come only from graded picks; pushes/voids/pending never count as wins/losses.

## Visual design & UX direction

- Responsive web prototype; production-quality polish expected (global design instruction lives in `.bolt/prompt`).
- **Approved black-and-gold design is final — do not redesign or rearrange.**
- Preserve approved layout; filtering/sorting must work on desktop and mobile.
- Stack: React + Tailwind, Lucide React icons, `@/` path alias; Supabase backend, Stripe payments, The Odds API.
- Admin follows a consistent tabbed dashboard pattern (Growth, Financials, Recruitment, Campaigns, Resources, Ops, System, Support); new admin surfaces should match this component pattern.

## Decisions, constraints & rationale

- Phased build: Phases 1–12 complete; **stopped, awaiting user approval before Phase 13**.
- Phase 8 (perf/security): server-side RPCs replace full-table fetches; shared odds fetch with labeled outage fallback; idempotent grading/financial ops; locked client-editable membership columns; server-side weekly reset; revoked leftover anon writes; admin System tab.
- Phase 10 (ops): admin Ops tab — read-only financial reconciliation (every creator earning must be exactly $0.50, discrepancies flagged never auto-corrected), support workflow with DB-hidden internal notes, retention funnel events, security-events feed; no destructive migrations.
- Phase 11: creators directory, leaderboard, prop-grading roadmap item (stuck, carried forward); fixed a Phase 11 regression that removed public access to the homepage leaderboard.
- Phase 12 (growth/recruitment) — completed:
  - Pre-existing partial foundation found in DB (marketing_campaigns, page_views, growth report function, followed-creator notification trigger) — **extended, not duplicated**; overlapping migration failed cleanly and applied nothing.
  - Admin Recruitment tab: prospects CRM (admin-only table, zero client grants/policies; six admin-checked functions) with full status pipeline and internal notes never exposed to non-admins; all outreach is manual — no email-sending code.
  - Admin Campaigns tab (CRUD) and Resources tab (compliance guardrails first, brand asset downloads, pitch/DM/email copy templates, onboarding instructions); budgets are tracking-only.
  - Attribution wired: page-view tracking (path + visitor hash only, insert column-narrowed), Stripe webhook records first-purchase/subscription marketing events via a service-role read-only lookup; attribution cannot create earnings/credits — ledger reconciliation confirms $0.50/row exactly.
  - Growth tab now has date-range Growth Report (7/30/90/365d with prior-period comparison); acquisition funnel; visitor metrics honestly labeled as starting this phase.
  - Creator onboarding enriched with 4-step Getting Started guide, transparent earnings/pricing/grading education; notifications: followed-creator new-pick toggle in Settings, in-app, never reveals locked picks.
  - Security: campaigns client grants fully revoked (function access only); privilege checks verified; builds green.
- Testing pattern: regression tests inside rolled-back transactions with role-switch; verified via privileged reads.

## Open questions & assumptions

- **Requires approval (carried forward):** Supabase managed backups/PITR unverified (may need paid plan — never claim backups work); stuck prop-grading roadmap item.
- **Needs configuration before launch:** Stripe live-mode keys + live webhook, custom domain/SSL, email provider (notifications currently in-app only).
- **Outside review required:** legal docs (ToS, Privacy, Refunds, Creator Terms) and gambling/compliance counsel per state before public launch; full adversarial security review before real-money scale.
- Cost figures are illustrative; no paid infrastructure changes without approval.
- Attribution depends on signup-time referral; unlinked signups count as organic by design.
- Do not independently expand public registration/launch activity; do not begin Phase 13 without approval.