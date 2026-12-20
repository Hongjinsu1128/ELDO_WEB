# Construction queue decision

## Approved rule

- Approved by the project owner on 2026-12-21: **one simultaneous building construction slot per settlement**.
- Unit recruitment queues are independent and are not counted against the building construction slot.
- The limit is a rule invariant; construction costs and durations remain balance settings.

## Current schema-v3 compatibility behavior

The live web save schema v3 stores the building queue on `FactionGameState`, not on an individual settlement. The current settlement projection assigns that legacy queue to the capital only. Therefore this implementation enforces a maximum of one active building construction in the faction's legacy queue, which is the only truthful representation available in schema v3.

This is a compatibility restriction, not the final multi-settlement behavior: it must not be presented as if every owned village already has its own independent queue.

## Required schema-v4 follow-up

When the explicitly approved save migration is undertaken:

1. Store the building queue on each settlement.
2. Enforce `BUILDING_QUEUE_SLOTS_PER_SETTLEMENT = 1` independently for every settlement.
3. Add migration and save/load round-trip tests proving old faction-level queue entries map to the capital exactly once.
4. Keep recruitment queues separate from building construction slots.

No save schema fields or migration behavior are changed by this decision commit.
