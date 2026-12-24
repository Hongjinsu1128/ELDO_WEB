# Unity ↔ ELDO_WEB rule reconciliation audit

- Audit date: 2026-12-21
- ELDO_WEB baseline audited: `main` at `d94e05c2212e41188fd298c707b9e0f3eef1b4c3`
- Unity reference baseline: `Hongjinsu1128/first` branch `feat/fantasy-manhwa-3d-foundation` at `6b95fad94fc5eb89e5d5a9f69858342ec232f6ec`
- Scope: stage 1 read-only audit baseline, followed by user-approved D1–D10 implementation. This file records the audit evidence; current decisions are in `docs/D1_D10_APPROVED_DECISIONS.md`.
- Source line numbers below are 1-based and refer to the exact commits above.

## 1. Authority and gates

1. `ELDO_WEB/src/core` is the only live web rules implementation.
2. `unity-rule-reference/` is read-only provenance and test-vector material. No imports, translation copies, build integration, or C# modifications.
3. The pause statement in `docs/POST_PHASE15_DISCUSSION.md` says gameplay implementation, GameState changes, and save migration remain unauthorized until separate approval. This audit therefore stops before stage 2.
4. `AI_START_HERE.md` describes C1 v0.4 and staged combat work as approved, but also explicitly retains G4 for active-save cutover and production deployment. This audit does not interpret C1 approval as D1 pause release or G4 approval.

## 2. Key rule comparison

| Area | ELDO_WEB live value / behavior | Unity reference value / behavior | Finding | Evidence |
|---|---|---|---|---|
| Resources | wood, stone, iron, food, gold | Same five resources | Same | `src/core/types.ts`; `PrototypeResourceBundle.cs` |
| Production per building level | lumber mill 10, quarry 8, iron mine 5, farm 12, trading post 4 per game hour | farm 2, pasture 1, lumberyard 2, quarry 1, mine 1; market yield 0 (compatibility field) | Different | `src/core/economy.ts:20-25`; Unity balance `:265-275` |
| Upkeep | four live unit types; food + gold rates (spearman .4/.05, archer .35/.06, heavy cavalry .8/.2, siege engine .6/.15 per hour) | settlement garrison spearmen/archers food 1/hour each; separate AI upkeep settings; no matching live four-type model | Different scope and values | `src/core/economy.ts:30-40`; Unity balance `:167-201, 265-270` |
| Building inventory | 10 faction-global building types | 11 settlement-local facilities: farm, lumberyard, quarry, mine, market, pasture, barracks, cavalry stable, workshop, smithy, lord castle | Different | `src/core/queues.ts:21-34`; `PrototypeCampaignCommand.cs:43-55`; unlock note |
| Construction duration | Web seconds by building/level (e.g. lumber mill 60×level; farm 45×level; barracks 120×level) | 1/2/5/10/20 campaign work hours by target level; default note says 1 campaign hour ≈ 60 real seconds | D3 conversion decision required | `src/core/queues.ts:21-34`; Unity balance `:323-329`; `PrototypeCampaignCommand.cs:74-86` |
| Clock | elapsed game seconds += real dt × speed; speeds 1/5/20 | Campaign work hours; Unity default comment maps one campaign hour to 60 real seconds | Different representation; preserve web clock under D3 recommendation | `src/core/economy.ts:141-149`; `march.ts:8, 20-28`; Unity balance `:323-329` |
| March | 4 live unit types; speed 4/4/6/2 tiles per game hour | Campaign settlement orders and 5-unit campaign force model | Not directly comparable | `src/core/march.ts:5-31`; Unity balance `:52-84` |
| Recruitment | 4 unit types queued; fixed unit cost × quantity and training seconds | 5 types; configurable packet costs and amounts; exact count is charged by per-resource ceiling division | Different | `src/core/queues.ts:37-44, 130-165`; `PrototypeRecruitmentRules.cs`; Unity balance `:349-359` |
| Building unlock | Basic unit building existence checked faction-wide; no local lord-castle progression | Facility IDs 0–10; economic levels no castle gate; military/smithy N=2–5 require same settlement castle N−1; queued castle can count | Different | `src/core/queues.ts:82-117`; `PrototypeCampaignFacilityRules.cs`; queue excerpt |
| Gold | Trading post yields +4/hour per level | Market yield is 0; market exchange only; gold income parameters are population per 1000 and +3 per lord-castle level | D2 required; source docs conflict (see §3) | `src/core/economy.ts:20-28`; Unity balance `:272-280` |
| Market exchange | No live market exchange command in audited core | 10 gold/lot; wood 15, stone 12, iron 8, food 30; 5 lots/market level | Missing in web; D2 required before deciding legacy trading_post handling | Unity balance `:272-280`; `PrototypeMarketExchangeRules.cs` |
| Defense | Combat V2 has composition-based `defInf/defCav` design; not connected to live combat | Unity campaign legacy single defense ratings plus smithy bonus; separate C1 V2 values exist in balance | V2 C1 v0.4 is the previously approved target (D7); legacy Unity values are audit-only | `src/core/combatV2/parameters.ts`; Unity balance `:52-84` |
| Capture prestige | 150 per captured territory | 12 per captured settlement/tile (campaign setting) | Different; D4 must choose target coronation pacing before changing either | `src/core/kingdom.ts:5-15`; Unity balance capture reward field (search source line in `:202-271`) |
| Rank thresholds | Grand lord: 3 settlements, 300 prestige, 2 house legacies. King: 8 settlements, 2 regions, 1200 prestige, 5 house, 2 imperial legacies | Same configured thresholds | Same | `src/core/kingdom.ts:5-15, 65-83`; Unity balance `:33-39` |
| Starting resources | 500 wood, 300 stone, 200 iron, 300 food, 100 gold | 100 wood, 80 stone, 50 iron, 1000 food, 100 gold | Different; both are explicitly provisional/implementation baselines | `src/core/newGame.ts:12-19`; Unity balance `:164-165` |
| Settlement state | Live GameState territory records; no live settlement building/loyalty/wall/garrison aggregate | Per-settlement facility levels, queue, wall, loyalty, garrison | Different; D6 storage decision gates persistence | `src/core/storage.ts`; Unity territory source and queue excerpt |
| Save format | GameState schema v3 | Unity campaign snapshot is not a web save schema | Keep web v3 unchanged until G4/D6 | `src/core/storage.ts`; `docs/POST_PHASE15_DISCUSSION.md` |

## 3. Source conflict / stale documentation

The Unity building-unlock note copied from `docs/ELDORIA_BUILDING_UNLOCK_RULES.md` still labels facility ID 4 Market as “Gold production”. The current Unity balance source says `facilityMarketHourlyYield = 0` and explicitly says the market is exchange-only; it also defines population/castle gold-income parameters and market lot prices. Therefore the note is stale and must not be treated as the authoritative current gold rule. D2 remains a user decision because it also determines the compatibility treatment for existing web `trading_post` saves.

The original stage brief's statement that the Unity market is exchange-only is supported by the balance source; the copied design note's “Market = Gold production” wording is not. D2 is now approved: market exchange-only, with gold income from population and lord-castle level. Legacy v3 `trading_post` levels remain inert compatibility data until explicit migration.

## 4. Vassal rule comparison

### Same values / semantics found

| Parameter | Web | Unity | Result |
|---|---:|---:|---|
| Tribute rates | generous 10%, standard 20%, harsh 35% | 10%, 20%, 35% | Same |
| Policy discontent/hour | −2 / 0 / +3 | −2 / 0 / +3 | Same |
| Dispatch share | 40% / 25% / 10% | 40% / 25% / 10% | Same |
| State thresholds | restless 40, disloyal 70, rebellion 90 | 40, 70, 90 | Same |
| Weak overlord penalty | power ratio <1.5 adds +4/hour | power ratio <150% adds +4/hour | Same |
| Tribute state multiplier | loyal 100%, restless 75%, disloyal/rebellion 0% | same | Same |
| Rank acceptance bonus | king 45, grand lord 15 | king 45, grand lord 15 | Same |
| Adjacent / shared enemy | +15 / +15 | +15 / +15 | Same |
| Existing-overlord penalty | −20 if current overlord is king, otherwise −40 | −20 if higher prestige, otherwise −40 | Conditional meaning differs |
| Acceptance threshold | 100 | 100 | Same |

### Differences requiring a decision or follow-up audit

- **Acceptance power input:** Web computes army ratio from faction unit counts, substitutes 3 when the vassal has no army but overlord does, then applies `min(75, ratio × 25)`. Unity receives `powerRatio` from caller and applies configurable `vassalPowerScorePerRatio` (default 25) capped at 75. Formula shape matches, but input derivation and zero-army behavior need golden vectors.
- **War pressure:** Unity adds `min(vassalWarPressureCap, warPressure)` to acceptance score. The audited web score has no war-pressure term. This is a real difference; keep unresolved under D7? No, diplomacy acceptance has no matching D ID; assign **D9 (new decision required)** before any alignment.
- **Overlord penalty condition:** Web checks whether existing overlord is a king; Unity checks whether existing overlord prestige is higher. Same penalty magnitudes, different predicate. Assign **D10 (new decision required)**.
- **Strike refusal / independence checks:** Unity exposes restless refusal 30% and disloyal independence check 15% in balance and returns these chances from `TickHour`. Web uses seeded rolls during vassal tick processing; confirm exact thresholds and timing with dedicated parity vectors before any change.
- **Max direct vassals:** Unity defaults king 8 / grand lord 3. Web reads `RANK_GOVERNANCE_RULES`; verify exact values against the current source before declaring parity.
- **Tribute rounding:** Unity computes integer floor of production × policy percent × state multiplier / 10000. Web floors hourly production × effective rate, capped by available vassal stock. Mathematically equivalent for integer hourly production; fractional hourly yields need a test vector.

References: `src/core/aiFactions.ts:107-135, 224-240, 430-510`; `unity-rule-reference/PrototypeVassalRules.cs:55-176`; `unity-rule-reference/Core/PrototypeCampaignBalanceSettings.cs:33-50`.

## 5. Full Unity balance settings inventory — authoritative source ranges

The following ranges cover every serialized balance field in the 376-line Unity settings source. Values are intentionally not silently copied into web code. This section is the exhaustive source index; individual fields remain in the read-only C# snapshot.

| Source lines | Parameter group | Reconciliation status |
|---|---|---|
| 27–29 | Frontier expansion, AI recovery | Web equivalents differ / not all mapped |
| 33–50 | Vassal rank, acceptance, tribute, discontent, dispatch, stability | Partial parity; §4 lists exact deltas |
| 52–58 | Five-unit attack/defense power, ram multiplier | Web V2 has separate approved formula model; do not map legacy values |
| 59–69 | Terrain matchup, garrison archers, unit counter multipliers | V2 parameter manifest comparison required; no activation here |
| 70–84 | Raid/skirmish/assault losses, wall, siege, loyalty damage, rounding | V2 parity audit remains separate from legacy Unity resolver |
| 85–112 | AI starting forces, recovery, war declaration, target scoring | No direct web parameter parity; audit only |
| 113–147 | Settlement growth, prosperity, population, development, starting garrisons | No live equivalent settlement model; D6/D8 relevant |
| 148–163 | Treaties, diplomacy drift, AI treaty thresholds | Partial web treaty model; detailed vectors pending |
| 164–165 | Starting resources | Different (see §2) |
| 167–201 | AI abstract production, reserves, military/economic targets | Web AI uses different economy model |
| 202–271 | War exhaustion, siege, target scores, garrison capacity, defense and capture prestige | Different scope / values; capture prestige D4 |
| 272–280 | Market yield compatibility field, gold income, exchange rates and lot limits | D2 |
| 281–313 | AI garrison placement, defense, expansion, dispatch, terrain movement | Different AI implementation |
| 314–322 | Political influence and vassal stability | Detailed mapping pending |
| 323–330 | Construction work hours | D3/D8 |
| 331–338 | Economic facility costs | Different from web queue prices |
| 339–348 | Military/realm facility costs, smithy and castle speed | Different from web queue prices |
| 349–355 | Five-unit field recruitment packet costs and packet sizes | D5 defers live 4→5 conversion |
| 356–359 | Settlement garrison recruitment costs | No equivalent live settlement queue |
| 360–362 | Settlement project costs | No direct equivalent |
| 363–375 | Wall/defense/fortification costs and levels | D7 target model is V2; legacy costs audit-only |

## 6. Decision register

| ID | Decision / disposition | Required before |
|---|---|---|
| D1 | **Approved:** runtime/gameplay development resumed by explicit user approval on 2026-12-21. | Stage 2 released; G4 remains separate |
| D2 | **Approved:** market is exchange-only; gold income from population + lord-castle level. Legacy v3 trading_post retained inert until explicit migration. | Stage 6 |
| D3 | **Approved:** keep web elapsed-game-seconds clock and 1/5/20x; 1 Unity campaign work hour = 60 real seconds at 1×. | Stage 4 |
| D4 | **Approved:** 150 prestige per successful settlement capture; eight captures align with the 1,200 coronation prestige threshold. Award only on successful ownership change. | Stage 7 |
| D5 | **Approved:** preserve four live v3 unit IDs during compatibility phase; explicit adapter mapping only. Five-unit C1 roster activates through G4-gated Combat V2 release. | Stage 5 |
| D6 | **Approved:** preserve GameState/save v3; read-only/in-memory settlement projection; legacy faction facilities/queues/inventory attributed to capital only. No v4 persistence before G4. | Stage 3 |
| D7 | **Approved:** C1 v0.4 is target combat model; continue isolated implementation and exact QA. Live consumers remain gated by G4/manual QA. | Already approved target; G4 for activation |
| D8 | **Approved:** one simultaneous construction slot per settlement; recruitment queues independent. v3 capital compatibility queue remains max one active building. | Stage 4 |
| D9 | **Approved:** include capped additive war-pressure score; Unity balance cap = 50; preserve 100 acceptance threshold and existing matching components. | Stage 7 |
| D10 | **Approved:** existing-overlord penalty uses higher prestige predicate; −20 if current overlord prestige is higher, otherwise −40 (ties included). | Stage 7 |

## 7. Stage 1 completion statement

- Missing reference artifacts have been added under `unity-rule-reference/`.
- README now records the exact Unity source commit and snapshot date.
- Web-vs-Unity comparison and vassal audit are recorded here.
- Every unresolved difference is assigned to D1–D10.
- Runtime source files, tests, balance values, GameState schema, saves, and workflows were not modified in this stage.
- No npm, typecheck, build, browser QA, or Unity test was run; this stage changes documentation/reference files only.
