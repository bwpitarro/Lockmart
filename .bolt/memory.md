# Project memory

## Product intent & audience

- Subscription-based sports pick and handicapping marketplace.
- Core features: user profiles, automated pick tracking, a creator fund, state-level eligibility controls.
- Two-sided audience: creators (handicappers) who sell picks/subscriptions, and subscribers who consume them.

## Brand personality & voice

- Inferred from product domain: trustworthy, data-forward, competitive-sports energy. Final tone pending design direction.

## Visual design & UX direction

- Responsive web prototype; target production-quality polish (see `.bolt/prompt` for the global design-quality instruction).
- Stack implies Tailwind-based layout, Lucide React icons, component-driven React UI.
- No established color palette, typography, or component patterns yet — awaiting Phase 0 + design instructions.

## Decisions, constraints & rationale

- Framework: vite-react (JSX + Tailwind + Lucide React + `@/` path alias; details in `.bolt/prompt`).
- Implementation is organized into phased steps starting at "Phase 0"; execute one phase at a time, verify build, report back before continuing.
- A separate "creator earnings addendum" supersedes any conflicting creator-earnings instructions encountered elsewhere.
- The phase list and addendum have NOT yet been read — both were attached as .docx files that arrived as unreadable binary/compressed data.

## Open questions & assumptions

- Phase list and creator-earnings addendum contents are unknown; user needs to paste them as plain text.
- Assumption: phases are sequential and Phase 0 is a foundational/bootstrap step (unconfirmed).
- Assumption: "state-level eligibility" means geo-restriction by US state (unconfirmed; details likely in docs).
- No current database/backend choice, auth approach, or API contract established yet.