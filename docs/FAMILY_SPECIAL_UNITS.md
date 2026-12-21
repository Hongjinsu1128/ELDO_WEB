# Family special units — data and validation phase

Source: `가문별 고유 병종 설계 초안` (2026-12-21).

## Design implemented
- 18 named houses each have one named special unit; two additional imperial-legacy units bring the data set to 20.
- Every unit is a variant of one existing Combat V2 class: spearman, archer, cavalry, ram or catapult. No new CombatUnitId or expanded matchup matrix is introduced by this data module.
- The data includes base class, six numeric stats, role, regional identity, cost multiplier, matching training-time multiplier and zero-or-one catalogue special rule.
- Regional passives follow the brief: north spear defense +8%; south archer speed +10%; west cavalry attack +6%; east ram/catapult attack +8% and archer attack +5%. Border regions receive half of each adjacent region's passive.
- The validation helper checks the family/imperial counts, unique IDs, budget caps (115%/135%), ±40% attack/defense variation, ±30% non-scout speed variation, carry range, mandatory weakness, cost floor (max(1, budget ratio × 1.1)), training-time parity and the 1.25 combined modifier cap.

## Source-table normalization
The proposed table has a few values outside its own variation constraints. The data uses the nearest boundary values so the validation gate can pass:
- Valencia infantry-defense: 30 → 28; Lawrence infantry/cavalry defense: 35/70 → 28/63; both are cavalry-class units and the +40% ceiling is 28/63.\n- Grimson attack/defense: 75/25/20 → 49/27/42; Wolfheim attack: 55 → 57; Vasquez attack: 65 → 49; Crowell infantry-defense: 20 → 21. These meet their base-class ±40% limits.\n- Vasquez cavalry-defense: 40 → 42 (spear baseline 70, minimum allowed 42).
- Iron Guard infantry/cavalry defense: 45/65 → 28/63, and speed 9 → 10.
- Stonehelm infantry/cavalry defense: 15/15 → 14/14.
- Aurelium imperial cavalry attack/defense: 104/55/80 → 126/28/63.
- Ancient repeating ballista attack/speed/carry: 85/4/0 → 84/5/13; its archer base-class carry now meets the 0.5x floor.
These are balance-data corrections only; they do not alter the shared resolver.

## Gate boundary
`src/core/balance/familyUnits.ts` is canonical design data plus a validator. It is not yet connected to live recruitment or Combat V2 resolution. The earlier resolver-side house matchup implementation remains a separate G3 review item: the design brief requires special units to inherit their base class counters and not create 25×25 matchups. Do not treat the data phase as approval to change the combat rules or save format.

Validation command: `npm run test:family-units`.
## Cost-normalized balance screening

A separate screening model is available as `npm run audit:family-balance`. It compares each special unit against the baseline of its own base class after scaling troop count by the special unit's cost multiplier. It reports attack efficiency, average defense efficiency, a geometric-mean combat-efficiency index and the strongest terrain-adjusted attack efficiency.

This is deliberately **not** presented as a battle win-rate simulation. It excludes rules that are not yet wired to the canonical family-unit data (S2–S9, SIEGE_COUNTER, raid casualty/carry rules, siege target effects, walls, garrison bonuses and exact resource recipes). Cross-class resource costs are not treated as interchangeable. The index is a triage signal, not a final balance pass/fail score.

Validation commands:
- `npm run test:family-units`
- `npm run audit:family-balance`
