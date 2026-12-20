# Facility construction queue validation excerpt (read-only)

- Source repository: `Hongjinsu1128/first`
- Source branch: `feat/fantasy-manhwa-3d-foundation`
- Source commit: `6b95fad94fc5eb89e5d5a9f69858342ec232f6ec`
- Source file: `unity/Assets/Scripts/PrototypeTerritoryWorld.cs`
- Source lines: 1419–1483 (method excerpt)
- Purpose: document the authoritative Unity-side settlement queue checks for reconciliation.
- This is documentation/reference only; it is not part of the web build.

```csharp
public bool TryEnqueueFacilityConstruction(string factionId, int x, int z,
    int facilityType, int workHours, out string reason)
{
    reason = string.Empty;
    PrototypeTerritoryTile tile = GetTile(x, z);
    if (string.IsNullOrEmpty(factionId) || IsFactionEliminated(factionId) ||
        tile == null || tile.ownerFactionId != factionId ||
        string.IsNullOrEmpty(tile.settlementId))
    {
        reason = "Construction requires an owned settlement.";
        return false;
    }
    if (facilityType < 0 || facilityType > 10 || workHours <= 0)
    {
        reason = "Construction facility or work duration is invalid.";
        return false;
    }
    if (tile.constructionQueue == null)
        tile.constructionQueue = new List<PrototypeSettlementConstructionOrder>();
    if (tile.constructionQueue.Count >= 32)
    {
        reason = "Settlement construction queue is full.";
        return false;
    }
    int currentLevel = GetFacilityLevel(tile, facilityType);
    int effectiveCastleLevel = tile.lordCastleLevel;
    for (int i = 0; i < tile.constructionQueue.Count; i++)
    {
        PrototypeSettlementConstructionOrder queued = tile.constructionQueue[i];
        if (queued == null) continue;
        if (queued.facilityType == facilityType)
            currentLevel = queued.targetLevel;
        if (queued.facilityType == 10)
            effectiveCastleLevel = Math.Max(effectiveCastleLevel, queued.targetLevel);
    }
    if (currentLevel >= 5)
    {
        reason = "Facility is already at maximum level or fully queued.";
        return false;
    }
    int targetLevel = currentLevel + 1;
    int requiredLocalCastleLevel =
        PrototypeCampaignFacilityRules.GetRequiredLocalLordCastleLevel(
            facilityType, targetLevel);
    if (PrototypeCampaignFacilityRules.RequiresLocalLordCastle(
        facilityType, targetLevel) &&
        effectiveCastleLevel < requiredLocalCastleLevel)
    {
        reason = "이 정착지의 영주성 레벨 " + requiredLocalCastleLevel +
            "이 필요합니다. 해당 마을의 영주성을 먼저 발전시키세요.";
        return false;
    }
    int effectiveWorkHours = workHours == PrototypeCampaignFacilityRules.ConstructionWorkHours
        ? PrototypeCampaignFacilityRules.GetConstructionWorkHours(targetLevel) : workHours;
    PrototypeCampaignBalanceSettings balance = PrototypeCampaignBalanceSettings.Current;
    int castleSpeedBonus = Math.Min(
        Math.Max(0, balance.lordCastleConstructionSpeedMaximum),
        Math.Max(0, effectiveCastleLevel) *
            Math.Max(0, balance.lordCastleConstructionSpeedPerLevel));
    effectiveWorkHours = Math.Max(1, (int)Math.Ceiling(effectiveWorkHours *
        (100 - castleSpeedBonus) / 100f));
    tile.constructionQueue.Add(new PrototypeSettlementConstructionOrder {
        facilityType=facilityType, targetLevel=targetLevel,
        remainingWorkHours=effectiveWorkHours
    });
    return true;
}
```

## Explicitly captured semantics

- Must be a living faction's owned tile with a non-empty settlement ID.
- Facility IDs 0–10 and positive work hours are required.
- Queue capacity is 32 orders per settlement.
- Queued upgrades advance the effective target level; an already queued lord castle also contributes to the effective local castle level.
- Maximum facility level is 5.
- Military facilities and smithy levels 2–5 require the same settlement's lord castle at target level minus one.
- Economic facilities do not require a lord castle.
- Castle construction speed bonus is capped by the configured maximum and is applied to the effective work duration.
- The order is appended only after all validation succeeds.
