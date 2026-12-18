# Project memory

## Product intent & audience

- **LockMart** — subscription-based sports pick and handicapping marketplace; two-sided: creators (handicappers) and subscribers.
- Core: user profiles, automated pick tracking/grading, creator fund, state-level eligibility controls (18+).
- Business model (fixed, do not change): $10/10 credits, $25/25 credits, $0.50 flat creator earning per successful pick unlock, Stripe fees deducted first then 80/20 creator/LockMart on net monthly subscription revenue, existing Creator Fund calculation and withdrawal rules, no auto monthly creator payouts, existing state restrictions.
- Prohibited: paid creator tiers, referral commissions, wagering, social/chat/leagues features, any new monetization models, spending ad money, auto-contacting prospects, changing eligibility rules.

## Brand personality & voice

- Trustworthy, data-forward, competitive-sports energy; honest/transparent (label stale/cached/estimated data; no manipulative notifications or inflated performance claims).
- Creator stats must come only from graded picks; pushes/voids/pending never count as wins/losses.
- Marketing/creator-facing copy must never guarantee winnings, profits, or creator income; templates carry mandatory disclaimers.

## Visual design & UX direction

- Responsive web prototype; production-quality polish expected (global design instruction lives in `.bolt/prompt`).
- **Approved black-and-gold design is final — do not redesign or rearrange.**
- Preserve approved layout; filtering/sorting must work on desktop and mobile.
- Stack: React + Tailwind, Lucide React icons, `@/` path alias; Supabase backend, Stripe payments, The Odds API.
- Admin dashboard pattern: feature tabs (System, Support, Ops, Growth, Marketing); new admin features build as new tabs/components, reuse existing ones rather than duplicating.

## Decisions, constraints & rationale

- Phases 1–12 complete; **stopped after Phase 12 completion report, awaiting user approval before Phase 13**.
- Phase 8–10 highlights: server-side RPCs, idempotent grading/financial ops, admin System/Ops tabs (reconciliation, retention, security events); Ops reconciliation is source of truth for gross / Stripe-fee / creator-liability / Fund / LockMart-revenue separation.
- Phase 11 (approved): conversion improvements, Creators page promotion surface, unlock nudges. Regression fixed in Phase 12: public leaderboard anon grant restored after Phase 11 had revoked it.
- Phase 12 (all additive — no financial logic, compensation, pricing, or historical data touched):
  - **Audit-first pattern**: reused Phase 7 attribution engine (share links `/c/:slug`, click/signup events, Promo Kit), Phase 7 Growth tab (all-time metrics), Phase 10 Ops dashboard; filled gaps only (recruitment, campaigns, resource center, reactivation notification, date-ranged growth report, page-view logging).
  - **Recruitment pipeline** (admin-only at DB level): prospect records with status flow (Prospect → Contacted → Interested → Follow-up Required → Registered → Active Creator / Not Interested), outreach logging, follow-up dates, registered-username capture, private internal notes, filters. No automatic contacting.
  - **Onboarding**: six-step "first week" playbook added to Become-a-Creator modal; transparent compensation statement.
  - **Marketing tab → Resources**: copy-to-clipboard template libraries (recruitment DMs, onboarding, social, email, platform descriptions).
  - **Attribution**: measurement only, no earnings link; idempotent signup events; attributable revenue in growth report; no IPs/user agents/locked-pick data.
  - **Growth report** (new `get_admin_growth_report` RPC): 7/30/90/365-day ranges, period comparisons, revenue by creator and by source (referred vs organic), unique visitors via new client-side `page_views` logger (insert-only, salted one-way hash, mounted in `App.tsx` router).
  - **Campaigns**: admin tracking records (objective, audience, channel, budget, dates, linked share link, results); budgets are tracking-only.
  - **Reactivation**: opt-in notification when a followed creator locks a pick ("just locked a new pick", never the selection/line/market); new Settings toggle, default on, one per pick.
- Testing pattern: all regression tests run inside rolled-back transactions with role-switch; RLS is the effective gate (anon grants removed for marketing tables — least privilege); verified via privileged reads; build green.
- Schema gotchas encountered: fee column is `platform_share` in `subscription_period_fees` (not `platform_fee`); new RPCs must include CTEs in final FROM; probe error handling should split `auth.uid()` checks from RLS failures.

## Open questions & assumptions

- Supabase managed backups/PITR unverified — REQUIRES APPROVAL (may need paid plan); do not claim backups work.
- Stripe live-mode keys + live webhook, custom domain/SSL, and email provider (needed for outbound email/win-back) all NEED CONFIGURATION before launch; no Stripe live payments, no real payouts.
- Outside review required: legal docs (ToS, Privacy, Refunds, Creator Terms) and gambling/compliance counsel per state before public launch; full adversarial security review before real-money scale.
- Marketing data is currently near-zero (no traffic yet); attribution and visitor metrics unproven at scale.
- Cost figures are illustrative estimates; no paid infrastructure changes without approval.
- Do not independently expand public registration/launch activity; do not begin Phase 13 without user approval.