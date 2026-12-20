# Settlement runtime compatibility layer

## Current implementation

`src/core/settlementModel.ts` exposes a read-only projection over the current GameState schema v3.

- Existing faction-wide buildings, queues, and resource wallet are displayed on the faction's capital only.
- Non-capital territories are represented as settlements with empty local facility/queue projections.
- Unowned villages and ruins have no owner wallet or facilities.
- The projection does not mutate GameState, write save data, infer local inventories, or create independent garrisons.
- The compatibility mode is explicit so UI code cannot mistake faction-wide values for authoritative local values.

## Why this is intentionally incomplete

The current save schema stores `buildings`, `queues`, `resources`, and `units` on `FactionGameState`, not on `TerritoryState`. D6/G4 requires preserving schema v3 until a separately approved save migration. Moving or duplicating these fields into territory records now would silently change save semantics and risk loss/duplication when loading old saves.

## Next settlement implementation steps

1. Keep this projection read-only while building settlement selection and detail UI.
2. Implement settlement-scoped command validation and execution only after a persisted settlement identity/state contract is approved.
3. Design a one-time schema migration with explicit old-save mapping and round-trip tests before any v4 cutover.
4. Keep combat V2 disconnected from live saves until G4.

## Validation status

Source-level review only. Typecheck, build, browser QA, and save round-trip tests have not yet run for this branch.

## Economy dashboard boundary

The village HUD's kingdom economy ledger uses `calculateEconomyBreakdown` to show gross production, troop upkeep (including marching units), net hourly change, and the faction's current stock. These figures remain faction-wide because schema v3 persists facilities, troops, and inventory on `FactionGameState`.

The settlement list reports the capital's legacy projection and explicitly marks non-capital settlements as lacking local facility/inventory data. It does not distribute faction totals across villages or claim local productivity comparisons. A true settlement productivity ranking and upgrade-priority calculation must wait until authoritative settlement-local facilities and stocks exist in the approved schema-v4 migration.
