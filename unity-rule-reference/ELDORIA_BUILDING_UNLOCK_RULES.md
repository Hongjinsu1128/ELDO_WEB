# Eldoria Building Unlock Rules

This is a read-only copy of the canonical Unity design note.

- Source repository: `Hongjinsu1128/first`
- Source branch: `feat/fantasy-manhwa-3d-foundation`
- Source commit: `6b95fad94fc5eb89e5d5a9f69858342ec232f6ec`
- Source path: `docs/ELDORIA_BUILDING_UNLOCK_RULES.md`
- Source blob: `3dda2a399f9096d321cc95e561bed559900c6097`
- Copied to ELDO_WEB: 2026-12-21
- Reference only; this document does not authorize runtime changes.

# Eldoria Building Unlock Rules

This document is the canonical design note for settlement facility progression. The runtime rule implementation lives in `PrototypeCampaignFacilityRules` and is enforced by `PrototypeTerritoryWorld.TryEnqueueFacilityConstruction`.

## Facility groups

| Facility ID | Facility | Purpose |
| ---: | --- | --- |
| 0 | Farm | Food production |
| 1 | Lumberyard | Wood production |
| 2 | Quarry | Stone production |
| 3 | Mine | Iron production |
| 4 | Market | Gold production |
| 5 | Pasture | Food production |
| 6 | Barracks | Spearmen and archers |
| 7 | Cavalry stable | Cavalry |
| 8 | Workshop | Rams and catapults |
| 9 | Smithy | Military equipment research |
| 10 | Lord castle | Settlement authority and construction progression |

## Unlock rules

### Economy facilities (IDs 0–5)

- Levels 1–5 can be built and upgraded without a lord-castle prerequisite.
- Economic development must not be blocked by military or authority progression.
- The ordinary resource, ownership, queue-capacity, and maximum-level checks still apply.

### Military and smithy facilities (IDs 6–9)

- Level 1 can be constructed without a lord castle.
- To queue level N (N = 2–5), the same settlement must have a lord castle at level N-1.
- A castle in another settlement never unlocks this settlement.
- A castle already queued earlier in this settlement's construction queue counts because the new order is appended after it.

### Lord castle (ID 10)

- The lord castle does not require itself as a prerequisite.
- Its level grants the configured construction-speed reduction to later orders in the same settlement.
- Its level unlocks higher levels of that settlement's military and smithy facilities.
- Castle progression is settlement-local; there is no realm-wide castle level.

## Recruitment and research scope

- Field-army recruitment currently uses kingdom-level facility availability because the field army and its treasury are kingdom-level campaign state: barracks unlock infantry, cavalry stable unlocks cavalry, and workshop unlocks siege engines.
- Settlement garrison recruitment remains local to a settlement with a completed barracks.
- Smithy combat research is represented by the highest completed smithy level owned by the faction and is applied to the faction's campaign combat. The smithy building itself and its castle prerequisite remain settlement-local.

These scopes are deliberate properties of the current campaign model. If field-army recruitment later becomes settlement-based, its command must carry a settlement identity and use that settlement's facility levels; do not simulate this with a UI-only restriction.

## AI construction placement

- AI economic facilities use the settlement site-selection rules and are not required to build a castle first.
- AI military facilities are placed where that settlement already has the needed local castle.
- When constructing a castle, AI prefers a settlement that already contains military facilities, so the castle unlocks the buildings it is intended to support.

## Implementation constraints

- Player and AI construction must continue through `PrototypeCampaignCommandExecutor` and the same territory construction validator.
- Do not add a parallel AI-only or UI-only unlock implementation.
- Preserve deterministic queue order, costs, work hours, and save compatibility.
- UI text must describe the actual prerequisite and must not imply that a different settlement's castle unlocks this one.

