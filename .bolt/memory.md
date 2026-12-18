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

- Phases 1–15 complete and approved. **Phase 16 (platform maturity/scalability/enterprise readiness) in progress — NOT a redesign or rewrite.**
- Phase 16 spec arrived truncated mid-§7 ("Logging of sensitive…"); §1 audit done and reported; paused awaiting the rest of the document before any major changes.
- §1 audit findings (no fixes applied yet; user approval required for fix order):
  1. **Security hole:** write RLS on `sports` (insert/update) and `membership_plans` (insert) allow any signed-in user, not admins only — fix via admin-checked server functions.
  2. Single admin account, no break-glass recovery.
  3. Performance debt: 81 RLS policies re-evaluate identity per row (need standard one-line wrap); 24 unindexed foreign keys; 16 unused indexes; 2 tables with duplicate read rules (creator_profiles, unlocked_picks); auth server connection cap 10.
  4. Housekeeping: 15 internal tables with dead read grants; one function with unset search path; pg_net in public schema; odds edge function is a 1,589-line file (maintainability risk).
  5. Unverified: Supabase backups/PITR (may need paid plan — never claim working); no uptime monitoring; single points of failure (one odds provider, one Stripe account, one admin).
  6. Frontend: single 807 KB bundle (202 KB gzip), no code splitting; 3 production-reachable dependency vulnerabilities (fixable via `npm audit fix`, pending approval).
- Proposed fix order (pending approval): close admin-write hole → mechanical perf fixes (policy wraps, index adds/drops, dedupes) → `npm audit fix` + build verify → bundle code splitting → dead grants cleanup. No financial formula changes; no data deletion.
- Prior-phase invariants to preserve: server-side idempotent financial ops; $0.50/earning reconciliation exact (discrepancies flagged, never auto-corrected); grading double-grade-proof, server-controlled; odds cached 5 min with labeled stale fallback; campaigns client grants revoked (function access only); manual outreach only; attribution measurement-only; no destructive migrations; historical records (financial/credits/earnings/picks/grading/audit) must never be deleted for performance.
- Testing pattern: regression tests inside rolled-back transactions with role-switch; load testing must use isolated/staging data, no real payments/payouts; clearly distinguish simulated vs verified capacity.

## Open questions & assumptions

- **Blocked:** Phase 16 document truncated mid-§7; need remainder (rest of security section, sections 8+, restrictions, report format) before proceeding beyond §1.
- Supabase managed backups/PITR unverified (may need paid plan); stuck prop-grading roadmap item carried forward.
- Needs configuration before launch: Stripe live-mode keys + live webhook, custom domain/SSL, email provider (notifications currently in-app only).
- Outside review required: legal docs and gambling/compliance counsel per state before launch; full adversarial security review before real-money scale.
- Cost/usage figures illustrative; no paid infrastructure changes without approval.
- Attribution depends on signup-time referral; unlinked signups count as organic by design.
- Do not begin Phase 16 fixes or expand launch activity without user approval.