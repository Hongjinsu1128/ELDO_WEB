# Unity rule source reference

This folder is a focused, read-only snapshot of reusable Eldoria campaign-rule source references copied from:

- Repository: `Hongjinsu1128/first`
- Branch: `feat/fantasy-manhwa-3d-foundation`
- **Exact source commit at snapshot:** `6b95fad94fc5eb89e5d5a9f69858342ec232f6ec`
- Commit date: `2026-12-20T02:10:01Z`
- Snapshot/copy date: `2026-12-21`
- Source root: `unity/Assets/Scripts` (plus the explicitly identified design note under `docs/`)

## Included scope

- Combat resolution and force/casualty primitives
- Shared resource value model
- Recruitment costs and building prerequisites
- Market resource-exchange rules
- Vassal rank, tribute, discontent, and rebellion rules
- Balance settings source used by those rules
- `PrototypeCampaignFacilityRules.cs`: source excerpt from `PrototypeCampaignCommand.cs`
- `FacilityConstructionQueueValidationExcerpt.md`: read-only excerpt of `PrototypeTerritoryWorld.TryEnqueueFacilityConstruction`
- `ELDORIA_BUILDING_UNLOCK_RULES.md`: copied Unity design note

## Integration boundary — mandatory

These are C# source references, not drop-in TypeScript modules. In particular, `PrototypeCampaignBalanceSettings` is a Unity `ScriptableObject`, and the rule classes read its static `Current` instance.

**The ELDO_WEB `src/core` TypeScript implementation remains the only live web runtime.** Do not import, translate-copy, compile, bundle, or otherwise integrate these C# references into the web runtime. Use them only for read-only audit and test-vector provenance. Do not edit the C# reference copies to make them appear aligned with web behavior.

ELDO_WEB already has its own TypeScript implementations under `src/core` (including economy, queues, combat, AI factions, world generation, and persistence). Do not create a second live rules implementation.

## Deliberately excluded

Unity HUD/presentation, MonoBehaviours, scene/bootstrap code, camera/rendering, editor validation scripts, and full AI/world simulation orchestration are excluded because they depend on the Unity runtime or are already represented by the web core.

## Snapshot maintenance

This snapshot is not automatically synchronized. Every audit must identify the exact source commit SHA. If the Unity branch advances, compare the source files and refresh the snapshot deliberately; never imply that this directory tracks the branch head.

## Reconciliation order

1. Compare combat parameters and loss/capture behavior with `src/core/combatV2`.
2. Compare recruitment costs and building prerequisites with `src/core/queues.ts` and web building/unit types.
3. Compare market exchange semantics with `src/core/economy.ts` and web trading implementation.
4. Compare vassal/tribute thresholds with `src/core/aiFactions.ts` and `src/core/kingdom.ts`.
5. Promote agreed shared values into one versioned balance manifest only after the user's runtime-pause release decision.
