# Project memory

## Product intent & audience

- **LockMart** — subscription-based sports pick and handicapping marketplace; two-sided: creators (handicappers) and subscribers.
- Core: user profiles, automated pick tracking/grading, creator fund, state-level eligibility controls (18+).
- Business model (fixed, do not change): $10/10 credits, $25/25 credits, $0.50 flat creator earning per successful pick unlock, Stripe fees deducted first then 80/20 creator/LockMart on net monthly subscription revenue, existing Creator Fund calculation and withdrawal rules, no auto monthly creator payouts, existing state restrictions.
- Prohibited: paid creator tiers, referral commissions, wagering, social/chat/leagues features, any new monetization models.

## Brand personality & voice

- Trustworthy, data-forward, competitive-sports energy; honest/transparent (label stale/cached/estimated data; no manipulative notifications or inflated performance claims).
- Creator stats must come only from graded picks; pushes/voids/pending never count as wins/losses.

## Visual design & UX direction

- Responsive web prototype; production-quality polish expected (global design instruction lives in `.bolt/prompt`).
- **Approved black-and-gold design is final — do not redesign or rearrange.**
- Preserve approved layout; filtering/sorting must work on desktop and mobile.
- Stack: React + Tailwind, Lucide React icons, `@/` path alias; Supabase backend, Stripe payments, The Odds API.

## Decisions, constraints & rationale

- Phased build: Phases 1–9 complete; **Phase 10 (launch ops) complete — stopped, awaiting user approval before Phase 11**. Phase 8 & 9 completion reports delivered.
- Phase 8 (perf/security): server-side RPCs replace full-table fetches; shared odds fetch with labeled outage fallback; idempotent grading/financial ops; 14 indexes; locked client-editable membership columns; server-side weekly reset; revoked leftover anon writes on 15 tables; admin System tab (health panels + illustrative cost table).
- Phase 10 (ops, all additive — no destructive migrations, no history altered):
  - New admin **Ops tab** alongside System and Support: financial reconciliation, retention/feedback, live security-events feed; health/monitoring remains on System tab with incident runbook.
  - Read-only reconciliation view: credit bundles, subscription invoices, unlock ledger (explicit check that every creator earning is exactly $0.50), payouts, Creator Fund, refunds/disputes; discrepancies flagged for admin review, never auto-corrected.
  - Support workflow: internal admin notes (hidden from customers at DB level), per-ticket action history, resolve-with-reply.
  - Retention: user feedback (1–5 + comment, one per user), checkout-start funnel events (subscribe + credit purchase), first-time vs repeat buyers, cancellations.
  - Security: repeated checkout failures auto-log security events (rate-limited logger); definer-checked admin access verified; AZ state gate tested end-to-end.
  - Performance: no changes needed — 20 unindexed FK columns documented with ~10k-row threshold before indexing; no new costs.
- Testing pattern: all regression tests run inside rolled-back transactions with role-switch; verified via privileged reads; build green.

## Open questions & assumptions

- Supabase managed backups/PITR unverified — REQUIRES APPROVAL (may need paid plan); do not claim backups work.
- Stripe live-mode keys + live webhook, custom domain/SSL, and email provider all NEED CONFIGURATION before launch; no Stripe live payments, no real payouts.
- Outside review required: legal docs (ToS, Privacy, Refunds, Creator Terms) and gambling/compliance counsel per state before public launch.
- Cost figures are illustrative estimates; no paid infrastructure changes without approval.
- Full adversarial security review recommended before real-money scale.
- Do not independently expand public registration/launch activity; do not begin Phase 11 without approval.