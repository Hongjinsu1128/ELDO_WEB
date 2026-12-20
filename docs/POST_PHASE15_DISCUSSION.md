# Post-Phase-15 — Remaining Design Decisions

Phase 1–15 implementation is complete. On 2026-12-21 the user explicitly approved D1–D10 and resumed runtime/gameplay development. The canonical approved decisions are recorded in [D1_D10_APPROVED_DECISIONS.md](D1_D10_APPROVED_DECISIONS.md). This document is retained as historical context; it does not override that decision register.

## 1. Combat system — target direction approved

**User decision (2026-12-13): adopt CORE SPEC v1.0 option B as the target combat system.**

The target system consists of:
- Five units: `spearman`, `archer`, `cavalry`, `ram`, `catapult`.
- Five orders: `raid`, `skirmish`, `assault`, `reinforce`, `vassal_strike`.
- Four combat terrains: `plains`, `highland`, `forest`, `snow`.

The user further directed that foundational combat laws must be defined independently of tunable balance values, like physical laws that apply universally. The design now distinguishes invariants from versioned balance parameters.

Primary unified rules draft: [Unified Combat Rulebook Draft](UNIFIED_COMBAT_RULEBOOK_DRAFT.md). Supporting source audit and migration plan: [CORE SPEC Combat Migration Design](CORE_SPEC_COMBAT_MIGRATION_DESIGN.md).

The unified draft v0.4 records the user's approval of U1–U15 as the C0 baseline. It establishes one attack/defense formula based on the unit-stat table, explicit target-by-target counter weighting, a single ordered resolution pipeline, fixed command permissions, and explicit force ownership. Balance values remain versioned parameters. C0 approval is a combat-law baseline. C1 v0.4 was subsequently approved as the staged runtime implementation baseline; see [PROJECT_STATUS.md](PROJECT_STATUS.md) and [D1_D10_APPROVED_DECISIONS.md](D1_D10_APPROVED_DECISIONS.md).

**Current gate:** C0 is approved. A complete C1 design candidate is drafted in [COMBAT_C1_FORMULA_TEST_DRAFT.md](COMBAT_C1_FORMULA_TEST_DRAFT.md), covering formulas, Q fixed-point arithmetic, G-01–G-20, siege/loyalty/plunder/upkeep, territory initialization, march supply, concurrency, v3 migration, and the single resolver integration contract. Independent arithmetic verification for G-01–G-10 and G-19–G-20, plus conversion/policy/boundary review for G-11–G-18, is recorded in C1 §26. Runtime TypeScript exact-match tests and automated checks remain part of the approved staged work. The user approved C1 v0.4 and D1–D10 implementation. Active-save replacement, destructive migration, and production deployment remain gated by G4/manual QA.

## 2. World dimensions and regional concepts

- Setting/CORE materials have referenced a 30×30 world; current web default is 48×32.
- Four climate zones are used by current world generation and victory logic.
- Other setting text references nine political regions. Political regions and climate zones must be defined as separate concepts.
- Decide the canonical world dimensions and the role/identity of political regions before changing generation or victory logic.

## 3. Faction scale

- Setting materials describe roughly 45–54 factions.
- Current web default uses one player plus seven AI factions.
- Decide whether the smaller count is intentional web scope or whether world generation should scale to the setting.

## 4. Legacy content counts

- Setting references 20 house legacies; current web definitions contain 18.
- Setting references 27–36 imperial legacies; current web definitions contain 8.
- Establish canonical lists, IDs/renaming policy, and any impact on coronation thresholds before content migration.

## 5. Economy and balance

- Combat, movement, upkeep, building costs, production, and starting resources include provisional or implementation-specific values.
- Balance values may change through versioned balance patches, but must not redefine foundational game rules.
- Balance changes must be versioned and limited to the approved D1–D10 decisions. Preserve schema-v3 save semantics until G4/manual QA authorizes a separate cutover.

## 6. Manual release checks

Automated CI for Phase 15 passed on its merged commit. The manual checklist in `RELEASE_READINESS.md` remains unchecked. No hands-on device QA or production deployment has been performed.

## Preserved baseline

- GameState schema v3.
- Existing save export/import path and saved-game data.
- Existing Godot source project unchanged.
- Phase 1–15 roadmap work completed.
- Combat V2 has an isolated domain core and staged adapters; live consumer activation remains gated by G4/manual QA.
