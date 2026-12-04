# Project memory

## Product intent & audience

- **LockMart** — subscription-based sports pick and handicapping marketplace; two-sided: creators (handicappers) and subscribers.
- Core: user profiles, automated pick tracking/grading, creator fund, state-level eligibility controls (18+ requirement).
- Business model (fixed, do not change): $10/10 credits, $25/25 credits, $0.50 per successful pick unlock, 80/20 creator/LockMart split of net monthly subscription revenue after Stripe fees, existing creator fund calculations and withdrawal rules, no auto monthly creator payouts, existing state restrictions.
- Prohibited: paid creator tiers, referral commissions, wagering, social networking/chat/leagues features.

## Brand personality & voice

- Trustworthy, data-forward, competitive-sports energy; honest/transparent (clearly label stale/cached/estimated data; no manipulative notifications or misleading performance claims).

## Visual design & UX direction

- Responsive web prototype; production-quality polish expected (global design instruction lives in `.bolt/prompt`).
- Approved existing layout is in place — preserve it; filtering/sorting must work on desktop and mobile.
- Stack: React + Tailwind, Lucide React icons, `@/` path alias; Supabase backend, Stripe payments, The Odds API.

## Decisions, constraints & rationale

- Phased implementation (Phases 1–8 complete); Phase 8 completion report delivered; **stopped — Phase 9 awaiting user approval**.
- Phase 8 (performance/reliability/security) results:
  - Server-side leaderboard/summary RPCs replace full-table client fetches (leaderboard, home, dashboard, profile); wallet history capped at 100; profile parlay N+1 batched; auth double-load fixed; 14 indexes added.
  - Shared odds fetch across pages; outage fallback shows last-known odds labeled with age; pick locking unaffected by caching; grading/financial ops idempotent; Stripe webhooks verified sound.
  - Security: revoked leftover anon write grants on 15 tables; locked client-editable `user_membership` plan/price/payment columns; membership weekly reset moved server-side; verified anon inserts blocked and legitimate signed-in writes unaffected.
  - Admin System tab added: live health panels (DB, grading, odds, payments; email shown as not configured) + illustrative cost table at 500/2.5k/10k/25k/50k users (estimates only).
- Guardrails honored: no schema restructuring/caching infra without demonstrated need; historical records (grading runs, ledger, audit log, corrections log) preserved; no destructive recovery testing; no real payments in tests.
- Rigorous workflow pattern: baseline audit → verify schemas before migrations → test RPCs with role-switch/rollback transactions → verify builds → confirm business-model unchanged in reports.

## Open questions & assumptions

- Supabase managed backups/PITR could not be verified — flagged REQUIRES APPROVAL (may need paid plan); do not claim backups work.
- Share-link click rate limiting not yet implemented — flagged as follow-up.
- Email provider not configured; health panel reports it as not configured.
- Full adversarial security review recommended by outside reviewer before real-money scale.
- Cost figures are illustrative estimates, not actual provider billing; no paid infrastructure without approval.