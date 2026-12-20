# Unity rule source reference

This folder is a focused snapshot of reusable Eldoria campaign-rule source files copied from:

- Repository: `Hongjinsu1128/first`
- Branch: `feat/fantasy-manhwa-3d-foundation`
- Source root: `unity/Assets/Scripts`

## Included scope

- Combat resolution and force/casualty primitives
- Shared resource value model
- Recruitment costs and building prerequisites
- Market resource-exchange rules
- Vassal rank, tribute, discontent, and rebellion rules
- Balance settings source used by those rules

## Integration boundary

These are C# source references, not drop-in TypeScript modules. In particular, `PrototypeCampaignBalanceSettings` is a Unity `ScriptableObject`, and the rule classes read its static `Current` instance. They must not be imported into the web runtime as-is.

ELDO_WEB already has its own TypeScript implementations under `src/core` (including economy, combat, AI factions, world generation, and persistence). Keep those implementations as the web runtime. Use this snapshot to audit and reconcile rule values and edge cases; do not maintain a second independent set of live rules.

## Deliberately excluded

Unity HUD/presentation, MonoBehaviours, scene/bootstrap code, camera/rendering, editor validation scripts, and full AI/world simulation orchestration are excluded because they depend on the Unity runtime or are already represented by the web core.

## Recommended reconciliation order

1. Compare combat parameters and loss/capture behavior with `src/core/combatV2`.
2. Compare recruitment costs and building prerequisites with `src/core/queues.ts` and the web building/unit types.
3. Compare market exchange semantics with `src/core/economy.ts` and the web trading implementation.
4. Compare vassal/tribute thresholds with `src/core/aiFactions.ts` and `src/core/kingdom.ts`.
5. Promote agreed shared values into one versioned balance manifest consumed by both clients.

Copied from the Unity branch head at the time of this commit. This folder is a reference snapshot and is not automatically synchronized with the Unity repository.
