# Project memory

## Product intent & audience

- **LockMart** — subscription-based sports pick and handicapping marketplace; two-sided: creators (handicappers) and subscribers.
- Core: user profiles, automated pick tracking/grading, creator fund, state-level eligibility controls (18+, 50 states configured with per-state feature controls).
- Business model (fixed, do not change): $10/10 credits, $25/25 credits, $1 credit per unlock, $0.50 flat creator earning per successful pick unlock, fund contributions $5 per $10 bundle / $12.50 per $25 bundle, Stripe fees deducted first then 80/20 creator/LockMart on net monthly subscription revenue, existing Creator Fund and withdrawal rules, no auto monthly creator payouts.
- Prohibited: paid creator tiers, referral commissions (attribution is measurement-only), wagering, social/chat/leagues features, new monetization models, ad-platform integrations.

## Brand personality & voice

- Trustworthy, data-forward, competitive-sports energy; honest/transparent (label stale/cached/estimated data; no manipulative notifications or inflated performance claims).
- Creator stats come only from graded picks; pushes/voids/pending never count as wins/losses.

## Visual design & UX direction

- Responsive web; production-quality polish expected (global design instruction lives in `.bolt/prompt`).
- **Approved black-and-gold design is final — do not redesign or rearrange.** Filtering/sorting must work on desktop and mobile.
- Stack: React + Tailwind, Lucide React icons, `@/` path alias; Supabase backend, Stripe payments, The Odds API.
- Admin follows a consistent tabbed dashboard pattern (Growth, Financials, Recruitment, Campaigns, Resources, Ops, System, Support); new admin surfaces should match.
- Mobile drawer nav, adaptive grids, loading skeletons and empty states present throughout.

## Decisions, constraints & rationale

- Phases 1–15 complete and approved; Phase 16 audit done (§1 only; spec was truncated mid-§7); **Phase 17 final audit & launch-readiness complete — user instruction: no further phases unless explicitly requested; awaiting review/approval.**
- Phase 16 §1 audit items status after Phase 17: the admin-write security hole (RLS on `sports` and `membership_plans` allowed any signed-in user) was **fixed and regression-verified** (client write grants revoked, misleading policies removed; no app code writes those tables). Other audit items (policy wraps, index cleanup, bundle splitting, dead grants) remain optional/small pending user go-ahead.
- Phase 17 key findings: all customer (15-step) and creator (14-step) journeys verified at code/database level (not live click-tested); grading scheduler **live, cron every 5 min, succeeding**, but no real completed-game grading cycle observed yet; prop grading not implemented (honest, carried forward). Financial ledger audited clean: 48 unlocks exact ($1 / $0.50 each), purchases match pricing, zero negative wallets; webhook idempotency (signature, exactly-once claiming, release-on-failure) confirmed. Seven privilege-escalation attacks tested; all blocked post-fix. One remaining UX defect class: six pages fail silently into empty states on load errors (cosmetic, pre-launch polish item).
- Prior-phase invariants to preserve: server-side idempotent financial ops; $0.50/earning reconciliation exact (discrepancies flagged, never auto-corrected); grading double-grade-proof, server-controlled; odds cached 5 min with labeled stale fallback; campaigns client grants revoked (function access only); manual outreach only; no destructive migrations; historical records (financial/credits/earnings/picks/grading/audit) never deleted for performance.
- Testing pattern: regression tests inside rolled-back transactions with role-switch; load testing uses isolated/staging data, no real payments/payouts; distinguish simulated vs verified.

## Open questions & assumptions

- Rest of the truncated Phase 16 spec (mid-§7 onward) never provided; Phase 16 perf/housekeeping fixes remain pending user approval.
- Supabase managed backups/PITR unverified (may need paid plan) — never claim working; no uptime monitoring or error reporting configured.
- Pre-launch blockers: legal documents (ToS, Privacy, Refund, Creator Terms — none exist; app needs legal pages added once written), state-by-state gambling counsel, Stripe live-mode keys + live webhook (user approval required), backups + monitoring setup.
- Other launch items: custom domain/SSL (currently `lockmart.bolt.host`), email provider (notifications in-app only), reword games-page "connect The Odds API" banner, formal support procedures, business/tax setup, sports-data licensing and payment-processor category approval (unconfirmed).
- No real payments or payouts without explicit user approval; state availability and registration settings unchanged.
- Attribution depends on signup-time referral; unlinked signups count as organic by design.
- Do not start any new phase or launch activity without user approval.