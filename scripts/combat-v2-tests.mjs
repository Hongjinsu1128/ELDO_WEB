import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const output = mkdtempSync(path.join(tmpdir(), "eldoria-combat-v2-"));
try {
  writeFileSync(path.join(output, "package.json"), '{"type":"module"}');
  const sources = [
    "src/core/combatV2/versions.ts",
    "src/core/combatV2/fixedPoint.ts",
    "src/core/combatV2/canonical.ts",
    "src/core/combatV2/types.ts",
    "src/core/combatV2/parameters.ts",
    "src/core/combatV2/resolver.ts",
    "src/core/combatV2/settlementTypes.ts",
    "src/core/combatV2/settlement.ts",
    "src/core/combatV2/consumers.ts",
    "src/core/combatV2/events.ts",
    "src/core/combatV2/losslessJson.ts",
    "src/core/combatV2/migrationPreview.ts",
    "src/core/combatV2/migrationApply.ts",
    "src/core/combatV2/worldAdapter.ts",
    "src/core/worldGen.ts",
    "src/core/constants.ts",
    "src/core/balance/unitArchetypes.ts",
    "src/core/balance/familyUnits.ts",
    "src/core/specialUnits.ts",
    "src/core/types.ts",
    "src/core/storage.ts",
    "src/core/queues.ts",
    "src/core/pathfinding.ts",
    "src/core/march.ts",
    "src/core/chronicle.ts",
    "src/core/combat.ts",
    "src/core/tileTerritory.ts",
    "src/core/legacy.ts",
  ];
  const compile = spawnSync(process.execPath, [path.join(root, "node_modules", "typescript", "bin", "tsc"),
    ...sources, "--target", "ES2022", "--module", "ESNext", "--moduleResolution", "bundler",
    "--strict", "--skipLibCheck", "--noEmitOnError", "--ignoreConfig", "--outDir", output,
  ], { cwd: root, encoding: "utf8" });
  if (compile.status !== 0) {
    process.stderr.write(String(compile.stdout ?? "") + String(compile.stderr ?? ""));
    if (compile.error) process.stderr.write(String(compile.error));
    process.exit(compile.status ?? 1);
  }

  const rewriteImports = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) rewriteImports(file);
      else if (entry.name.endsWith(".js")) {
        const source = readFileSync(file, "utf8")
          .replaceAll('from "./versions"', 'from "./versions.js"')
          .replaceAll('from "./fixedPoint"', 'from "./fixedPoint.js"')
          .replaceAll('from "./parameters"', 'from "./parameters.js"')
          .replaceAll('from "./canonical"', 'from "./canonical.js"')
          .replaceAll('from "./resolver"', 'from "./resolver.js"')
          .replaceAll('from "./consumers"', 'from "./consumers.js"')
          .replaceAll('from "./events"', 'from "./events.js"')
          .replaceAll('from "./losslessJson"', 'from "./losslessJson.js"')
          .replaceAll('from "./migrationPreview"', 'from "./migrationPreview.js"')
          .replaceAll('from "./migrationApply"', 'from "./migrationApply.js"')
          .replaceAll('from "./combatV2/parameters"', 'from "./combatV2/parameters.js"')
          .replaceAll('from "../worldGen"', 'from "../worldGen.js"')
          .replaceAll('from "../storage"', 'from "../storage.js"')
          .replaceAll('from "../legacy"', 'from "../legacy.js"')
          .replaceAll('from "../specialUnits"', 'from "../specialUnits.js"')
          .replaceAll('from "../balance/unitArchetypes"', 'from "../balance/unitArchetypes.js"')
          .replaceAll('from "./balance/unitArchetypes"', 'from "./balance/unitArchetypes.js"')
          .replaceAll('from "./unitArchetypes"', 'from "./unitArchetypes.js"')
          .replaceAll('from "../balance/familyUnits"', 'from "../balance/familyUnits.js"')
          .replaceAll('from "./legacy"', 'from "./legacy.js"')
          .replaceAll('from "./specialUnits"', 'from "./specialUnits.js"')
          .replaceAll('from "./balance/familyUnits"', 'from "./balance/familyUnits.js"')
          .replaceAll('from "./combatV2/types"', 'from "./combatV2/types.js"')
          .replaceAll('from "./combat"', 'from "./combat.js"')
          .replaceAll('from "./tileTerritory"', 'from "./tileTerritory.js"')
          .replaceAll('from "./pathfinding"', 'from "./pathfinding.js"')
          .replaceAll('from "./constants"', 'from "./constants.js"')
          .replaceAll('from "./settlementTypes"', 'from "./settlementTypes.js"')
          .replaceAll('from "./types"', 'from "./types.js"')
          .replaceAll('from "../types"', 'from "../types.js"');
        writeFileSync(file, source);
      }
    }
  };
  rewriteImports(output);
  const fixed = await import(pathToFileURL(path.join(output, "combatV2", "fixedPoint.js")).href);
  const parameters = await import(pathToFileURL(path.join(output, "combatV2", "parameters.js")).href);
  const resolver = await import(pathToFileURL(path.join(output, "combatV2", "resolver.js")).href);
  const familyUnits = await import(pathToFileURL(path.join(output, "balance", "familyUnits.js")).href);
  const canonical = await import(pathToFileURL(path.join(output, "combatV2", "canonical.js")).href);
  const settlement = await import(pathToFileURL(path.join(output, "combatV2", "settlement.js")).href);
  const consumers = await import(pathToFileURL(path.join(output, "combatV2", "consumers.js")).href);
  const losslessJson = await import(pathToFileURL(path.join(output, "combatV2", "losslessJson.js")).href);
  const migrationPreview = await import(pathToFileURL(path.join(output, "combatV2", "migrationPreview.js")).href);
  const legacyUnitCompatibility = migrationPreview;
  const migrationApply = await import(pathToFileURL(path.join(output, "combatV2", "migrationApply.js")).href);
  const worldGen = await import(pathToFileURL(path.join(output, "worldGen.js")).href);
  const worldAdapter = await import(pathToFileURL(path.join(output, "combatV2", "worldAdapter.js")).href);
  const queues = await import(pathToFileURL(path.join(output, "queues.js")).href);
  const march = await import(pathToFileURL(path.join(output, "march.js")).href);
  const specialUnits = await import(pathToFileURL(path.join(output, "specialUnits.js")).href);

  // Settlement-local persisted state maps to a stable V2 world without inventing non-capital data.
  const adapterFixture = {
    schemaVersion: 4,
    worldSeed: "adapter-fixture",
    worldWidth: 2,
    worldHeight: 1,
    worldTiles: [
      { x: 0, y: 0, climateZone: "west", terrain: "grassland", ownerFactionId: "player" },
      { x: 1, y: 0, climateZone: "west", terrain: "forest", ownerFactionId: null },
    ],
    elapsedSeconds: 0,
    factions: [{
      id: "player", name: "Player",
      legacyProgress: { houseLegacyLevels: { house_01: 1, house_02: 1 }, imperialLegacyIds: ["imperial_legacy_02"] },
      relicEffects: [],
    }],
    marches: [],
    territories: [
      { id: "capital_player", ownerFactionId: "player", position: { x: 0, y: 0 }, kind: "capital",
        economyState: { resources: { wood: 100, stone: 100, iron: 100, food: 100, gold: 100 },
          storageCapacity: { wood: 800, stone: 800, iron: 800, food: 800, gold: 800 },
          population: 1000, lordCastleLevel: 1,
          buildingQueue: [{ id: "build-wall", buildingType: "wall", targetLevel: 1, remainingSeconds: 1 }],
          unitQueue: [{ id: "train-archers", unitType: "archer", quantity: 2, remainingSeconds: 1 }] },
        combatState: { loyalty: 100, loyaltyRecoveryProgressSeconds: 0, localGarrison: { spearman: 5, house_special_01: 2, imperial_ancient_repeating_ballista: 1 },
          localBuildings: { barracks: 1, legacy_hall: 1 }, wallLevel: 0,
          captureProtection: { protected: false, reason: null, source: null },
          occupation: null, combatTerrain: "plains" } },
      { id: "neutral_village", ownerFactionId: null, position: { x: 1, y: 0 }, kind: "village",
        economyState: { resources: { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 },
          storageCapacity: { wood: 800, stone: 800, iron: 800, food: 800, gold: 800 },
          population: 250, lordCastleLevel: 0, buildingQueue: [], unitQueue: [] },
        combatState: { loyalty: 100, loyaltyRecoveryProgressSeconds: 0, localGarrison: {},
          localBuildings: {}, wallLevel: 0,
          captureProtection: { protected: false, reason: null, source: null },
          occupation: null, combatTerrain: "forest" } },
    ],
    chronicle: [],
  };
  assert.equal(specialUnits.getSpecialUnitCombatProfile("house_special_01"), "cavalry");
  assert.equal(specialUnits.getSpecialUnitCombatProfile("house_special_02"), "cavalry");
  assert.equal(specialUnits.getSpecialUnitCombatProfile("house_special_03"), "cavalry");
  assert.equal(specialUnits.getSpecialUnitCombatProfile("house_special_04"), "spearman");
  assert.equal(specialUnits.getSpecialUnitCombatProfile("house_special_05"), "archer");
  assert.equal(specialUnits.getSpecialUnitCombatProfile("imperial_guard_01"), "imperial_guard", "neutral guardian compatibility remains supported");
  assert.equal(specialUnits.getSpecialUnitCombatProfile("imperial_ancient_repeating_ballista"), "archer");
  assert.equal(specialUnits.getSpecialUnitCombatProfile("imperial_aurelium_heavy_cavalry"), "cavalry");
  assert.equal(familyUnits.getImperialSpecialUnitForLegacyId("imperial_legacy_01").unitId, "imperial_aurelium_heavy_cavalry");
  assert.equal(familyUnits.getImperialSpecialUnitForLegacyId("imperial_legacy_02").unitId, "imperial_ancient_repeating_ballista");
  const houseProfiles = specialUnits.HOUSE_SPECIAL_UNIT_DEFINITIONS;
  assert.equal(houseProfiles.length, 18, "all 18 houses require explicit special-unit definitions");
  assert.equal(new Set(houseProfiles.map((entry) => JSON.stringify(entry.stats))).size, 18,
    "all 18 houses must have independently differentiated six-stat profiles");
  assert.equal(new Set(houseProfiles.map((entry) => JSON.stringify(entry.training))).size, 18,
    "all 18 houses must have independently tuned recruitment costs and durations");
  assert.equal(new Set(houseProfiles.map((entry) => entry.role)).size, 18,
    "all 18 houses must have distinct tactical role identities");
  assert.ok(houseProfiles.every((entry) => Object.values(entry.matchups).every((value) => value === "1")),
    "family identity must not override the shared canonical class-counter matrix");
  assert.equal(specialUnits.getSpecialUnitMatchupModifier("house_special_01", "cavalry"), "1");
  assert.equal(specialUnits.getSpecialUnitMatchupModifier("house_special_03", "archer"), "1");
  assert.equal(specialUnits.getSpecialUnitMatchupModifier("unknown_unit", "cavalry"), "1");
  assert.equal(specialUnits.ignoresCavalryCounter("house_special_07"), true,
    "family S2 must remove the canonical cavalry counter for its designated unit");
  assert.equal(specialUnits.ignoresCavalryCounter("house_special_06"), false,
    "family units without S2 must retain the canonical class counter");

  assert.equal(specialUnits.getHouseSpecialUnitDefinition("house_special_01").stats.atk, "100");
  assert.equal(specialUnits.getHouseSpecialUnitDefinition("house_special_18").stats.spd, "10");
  assert.equal(specialUnits.getSpecialUnitMovementSpeed("house_special_03"), 13);
  assert.equal(specialUnits.getSpecialUnitMovementSpeed("imperial_ancient_repeating_ballista"), 5);
  assert.equal(specialUnits.getSpecialUnitFoodUpkeep("imperial_aurelium_heavy_cavalry"), 4);
  assert.equal(specialUnits.getSpecialUnitFoodUpkeep("house_special_13"), 1);
  assert.equal(specialUnits.getSpecialUnitGoldUpkeep("house_special_09"), 0.2,
    "Vasquez S5 must expose its additional gold upkeep per unit per hour");
  assert.equal(specialUnits.getSpecialUnitGoldUpkeep("house_special_08"), 0,
    "units without S5 must not incur special gold upkeep");

  assert.notDeepEqual(
    specialUnits.getSpecialUnitTrainingRule("house_special_01"),
    specialUnits.getSpecialUnitTrainingRule("house_special_02"),
    "different house combat archetypes must have different training costs/times",
  );
  assert.equal(specialUnits.getSpecialUnitCombatProfile("house_special_19"), null,
    "unknown house special IDs must not silently map to a combat profile");

  const adaptedWorld = worldAdapter.createCombatWorldFromGameState(adapterFixture);
  const adaptedSpecial = adaptedWorld.territories.capital_player.localGarrison.find((stack) => stack.sourceUnitId === "house_special_01");
  assert.equal(adaptedSpecial.combatStats.atk, "100", "garrison adapter must use canonical family attack stats");
  assert.equal(adaptedSpecial.combatStats.defCav, "55", "garrison adapter must use canonical family cavalry defense");
  const adaptedImperial = adaptedWorld.territories.capital_player.localGarrison.find((stack) => stack.sourceUnitId === "imperial_ancient_repeating_ballista");
  assert.equal(adaptedImperial.unitId, "archer", "imperial ballista must use its canonical ranged combat class");
  assert.equal(adaptedImperial.combatStats.atk, "84", "imperial ballista must use its own base attack stat");

  const completedQueues = queues.tickQueues(adapterFixture, 1);
  const specialSpearQueue = queues.enqueueUnitTraining(completedQueues.state, "player", "house_special_01", 1, "train-special-spear", "capital_player");
  const specialArcherQueue = queues.enqueueUnitTraining(completedQueues.state, "player", "house_special_02", 1, "train-special-archer", "capital_player");
  const imperialBallistaQueue = queues.enqueueUnitTraining(completedQueues.state, "player", "imperial_ancient_repeating_ballista", 1, "train-imperial-ballista", "capital_player");
  assert.ok(imperialBallistaQueue.territories.find((entry) => entry.id === "capital_player").economyState.unitQueue
    .some((entry) => entry.unitType === "imperial_ancient_repeating_ballista"),
  "capturing imperial legacy 01 must unlock recruitment of its canonical ballista unit");
  const spearResources = specialSpearQueue.territories.find((entry) => entry.id === "capital_player").economyState.resources;
  const archerResources = specialArcherQueue.territories.find((entry) => entry.id === "capital_player").economyState.resources;
  assert.notDeepEqual(spearResources, archerResources,
    "special-unit archetypes must pay their own differentiated resource costs");
  const syncedCapital = completedQueues.state.territories.find((entry) => entry.id === "capital_player");
  assert.equal(syncedCapital.combatState.localGarrison.archer, 2,
    "completed recruitment must update the capital-local V2 garrison");
  assert.equal(syncedCapital.combatState.wallLevel, 1,
    "completed wall construction must update the capital-local V2 wall level");
  assert.equal(syncedCapital.combatState.localBuildings.wall, 1,
    "completed building construction must update the capital-local V2 building ledger");

  const specialMarchState = march.dispatchMarch(adapterFixture, {
    id: "special-unit-dispatch", factionId: "player", destination: { x: 1, y: 0 },
    units: { house_special_01: 1 },
  });
  const specialMarchOrigin = specialMarchState.territories.find((entry) => entry.id === "capital_player");
  assert.equal(specialMarchOrigin.combatState.localGarrison.house_special_01, 1,
    "dispatching one special unit must preserve the remaining special garrison");
  assert.equal(specialMarchOrigin.combatState.localGarrison.imperial_ancient_repeating_ballista, 1,
    "dispatching another unit must not erase a different special garrison");
  assert.equal(specialMarchState.marches.find((entry) => entry.id === "special-unit-dispatch").units.house_special_01, 1,
    "special unit identity must be retained in the march payload");

  const adaptedWorldA = worldAdapter.createCombatWorldFromGameState(adapterFixture);
  const adaptedWorldB = worldAdapter.createCombatWorldFromGameState(adapterFixture);
  assert.deepEqual(adaptedWorldA, adaptedWorldB, "GameState to Combat V2 world adapter must be deterministic");
  assert.equal(adaptedWorldA.territories.capital_player.localGarrison.length, 3,
    "base and unlocked special garrisons must project to canonical V2 stacks");
  assert.equal(adaptedWorldA.territories.capital_player.localGarrison[0].quantity, 5);
  assert.equal(adaptedWorldA.territories.capital_player.localGarrison[1].unitId, "cavalry",
    "house special 01 must use the spearman archetype profile");
  assert.equal(adaptedWorldA.territories.capital_player.localGarrison[1].sourceUnitId, "house_special_01");
  assert.equal(adaptedWorldA.territories.capital_player.localGarrison[2].unitId, "archer");
  assert.equal(adaptedWorldA.territories.capital_player.localGarrison[2].sourceUnitId, "imperial_ancient_repeating_ballista");
  assert.equal(adaptedWorldA.territories.capital_player.localBuildings.barracks, 1);
  assert.equal(adaptedWorldA.territories.neutral_village.localGarrison.length, 0,
    "neutral/non-capital settlements must not inherit faction garrison");
  assert.equal(adaptedWorldA.territories.neutral_village.combatTerrainId, "forest");
  assert.equal(adaptedWorldA.factions.player.resourcesQ.wood, 100_000_000n);

  // New continental maps must use the final two painterly atlas cells and remain deterministic.
  const terrainWorldA = worldGen.generateContinentalWorld("terrain-atlas-regression", { terrainRevision: "v3" });
  const terrainWorldB = worldGen.generateContinentalWorld("terrain-atlas-regression", { terrainRevision: "v3" });
  const terrainWorldV2 = worldGen.generateContinentalWorld("terrain-atlas-regression", { terrainRevision: "v2" });
  assert.deepEqual(terrainWorldA.tiles, terrainWorldB.tiles);
  assert.ok(terrainWorldA.tiles.some((tile) => tile.terrain === "river"), "continental world should generate river tiles");
  assert.ok(terrainWorldA.tiles.some((tile) => tile.terrain === "rocky_shore"), "continental world should generate rocky shore tiles");
  assert.ok(terrainWorldA.tiles.some((tile) => tile.terrain === "wasteland"), "continental world should generate arid wasteland tiles");
  assert.ok(terrainWorldV2.tiles.every((tile) => tile.terrain !== "river" && tile.terrain !== "rocky_shore"),
    "continental-v2 generation must remain byte-compatible with existing saves");
  assert.ok(terrainWorldA.villages.every((village) =>
    terrainWorldA.tiles.find((tile) => tile.x === village.position.x && tile.y === village.position.y)?.terrain !== "river"));
  assert.ok(terrainWorldA.factionSpawns.every((spawn) =>
    terrainWorldA.tiles.find((tile) => tile.x === spawn.position.x && tile.y === spawn.position.y)?.terrain !== "river"));
  const Q = 1_000_000n;

  assert.equal(canonical.sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(fixed.decimalToQ("1.12"), 1_120_000n);
  assert.equal(fixed.decimalToQ("0.0000009"), 0n);
  assert.throws(() => fixed.decimalToQ("1e3"), TypeError);
  assert.throws(() => fixed.decimalToQ("-0.1"), TypeError);
  assert.equal(fixed.mulQ(1_500_000n, 1_500_000n), 2_250_000n);
  assert.equal(fixed.divQ(Q, 3n * Q), 333_333n);
  assert.throws(() => fixed.divQ(Q, 0n), RangeError);
  assert.equal(fixed.floorNthRoot(15n, 2), 3n);
  assert.equal(fixed.floorNthRoot(16n, 2), 4n);
  assert.equal(fixed.floorNthRoot(80n, 3), 4n);
  assert.equal(fixed.powIntegerQ(1_500_000n, 3), 3_375_000n);
  assert.equal(fixed.powRationalQ(1_500_000n, 3, 2), 1_837_117n);
  assert.equal(fixed.powRationalQ(2n * Q, 3, 2), 2_828_427n);
  assert.equal(fixed.qToDecimal(1_234_567n), "1.234567");
  assert.deepEqual(parameters.validateCombatParameterManifest(parameters.COMBAT_PARAMETER_MANIFEST), []);

  const makeStack = (stackId, ownerFactionId, unitId, quantity, state) => ({
    stackId, ownerFactionId, unitId, quantity, sourceTerritoryId: ownerFactionId + "-home",
    currentLocation: { x: 0, y: 0 }, state,
  });
  const withSnapshotHash = (snapshot) => {
    const { snapshotHash: _previousHash, ...snapshotBody } = snapshot;
    const normalized = { worldGenerationVersion: "eldoria-world/1", ...snapshotBody };
    return { ...normalized, snapshotHash: canonical.hashCombatInputSnapshot(normalized) };
  };
  const makeInput = ({ commandType, attackerUnit, attackerCount, defenderUnit, defenderCount, wallLevel = 0,
    supportDefender = false, attackerStacks: customAttackers, defenderStacks: customDefenders, localBuildings = {}, loyalty = 100,
    lootableResourcesQ = { wood: 0n, stone: 0n, iron: 0n, food: 0n, gold: 0n } }) => withSnapshotHash({
    battleId: "cmd-test", command: {
      commandId: "cmd-test", ownerFactionId: "attacker", commandType,
      targetTerritoryId: "target", originTerritoryId: "attacker-home", arrivalGameSecondQ: 0n,
      participantCommandIds: [],
    },
    attackerStacks: customAttackers ?? [makeStack("a-1", "attacker", attackerUnit, attackerCount, "marching")],
    territory: {
      territoryId: "target", ownerFactionId: "defender", loyalty,
      loyaltyRecoveryProgressSecondsQ: 0n,
      localGarrison: customDefenders && !supportDefender ? customDefenders
        : defenderCount > 0 && !supportDefender ? [makeStack("d-1", "defender", defenderUnit, defenderCount, "garrison")] : [],
      localBuildings, wallLevel, captureProtection: { protected: false, reason: null, source: null },
      occupation: null, visualTerrainId: "plain", combatTerrainId: "plains",
    },
    fieldSupportStacks: customDefenders && supportDefender ? customDefenders.map((stack) => ({ ...stack, state: "reserved" }))
      : defenderCount > 0 && supportDefender ? [makeStack("d-1", "defender", defenderUnit, defenderCount, "reserved")] : [],
    lootableResourcesQ,
    rulesetVersion: "eldoria-combat/1", balanceParameterVersion: "eldoria-balance/2",
  });
  const goldenStacks = (prefix, owner, state, entries) => entries.map(([unit, quantity], index) =>
    makeStack(`${prefix}-${index + 1}`, owner, unit, quantity, state));
  const makeGoldenInput = ({ commandType, attackers, defenders, wallLevel = 0 }) => withSnapshotHash({
    battleId: "golden-test", command: {
      commandId: "golden-test", ownerFactionId: "attacker", commandType,
      targetTerritoryId: "target", originTerritoryId: "attacker-home", arrivalGameSecondQ: 0n,
      participantCommandIds: [],
    },
    attackerStacks: goldenStacks("ga", "attacker", "marching", attackers),
    territory: {
      territoryId: "target", ownerFactionId: "defender", loyalty: 100,
      loyaltyRecoveryProgressSecondsQ: 0n,
      localGarrison: goldenStacks("gd", "defender", "garrison", defenders),
      localBuildings: {}, wallLevel, captureProtection: { protected: false, reason: null, source: null },
      occupation: null, visualTerrainId: "plain", combatTerrainId: "plains",
    },
    fieldSupportStacks: [], lootableResourcesQ: { wood: 0n, stone: 0n, iron: 0n, food: 0n, gold: 0n },
    rulesetVersion: "eldoria-combat/1", balanceParameterVersion: "eldoria-balance/2",
  });
  const g01 = resolver.resolveCombat(makeGoldenInput({
    commandType: "raid", attackers: [["spearman", 10], ["archer", 5]],
    defenders: [["spearman", 8], ["cavalry", 2]],
  }));
  assert.equal(g01.attackPowerQ, 746_500_000n);
  assert.equal(g01.defensePowerQ, 400_000_000n);
  assert.equal(g01.powerRatioQ, 1_866_250n);
  const houseAttackerInput = makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 10,
    defenderUnit: "spearman", defenderCount: 0,
    attackerStacks: [{
      ...makeStack("house-attacker", "attacker", "spearman", 10, "marching"),
      sourceUnitId: "house_special_03",
      combatStats: specialUnits.getHouseSpecialUnitDefinition("house_special_03").stats,
    }],
  });
  const houseAttack = resolver.resolveCombat(houseAttackerInput);
  const baseAttack = resolver.resolveCombat(makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 10,
    defenderUnit: "spearman", defenderCount: 0,
  }));
  assert.notEqual(houseAttack.attackPowerQ, baseAttack.attackPowerQ,
    "Combat V2 must calculate attack power from the house's own stat sheet");
  assert.equal(houseAttack.attackPowerQ, 1_340_900_000n,
    "house-specific attack stat must be applied without replacing the shared resolver");
  const matchupBaseInput = makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 10,
    defenderUnit: "cavalry", defenderCount: 10,
  });
  const matchupSpecialInput = withSnapshotHash({
    ...matchupBaseInput,
    attackerStacks: [{
      ...matchupBaseInput.attackerStacks[0],
      sourceUnitId: "house_special_01",
      combatStats: specialUnits.getHouseSpecialUnitDefinition("house_special_01").stats,
    }],
  });
  const matchupBase = resolver.resolveCombat(matchupBaseInput);
  const matchupSpecial = resolver.resolveCombat(matchupSpecialInput);
  assert.equal(specialUnits.getSpecialUnitMatchupModifier("house_special_01", "cavalry"), "1",
    "family identity must use the shared canonical class-counter matrix");
  assert.equal(matchupSpecial.attackPowerQ,
    resolver.resolveCombat(matchupSpecialInput).attackPowerQ,
    "house attack resolution must remain deterministic for identical snapshots");

  const ballistaDefinition = familyUnits.getFamilySpecialUnit("imperial_ancient_repeating_ballista");
  assert.ok(ballistaDefinition, "imperial repeating ballista must have a canonical combat definition");
  assert.equal(ballistaDefinition.specialRule, null,
    "imperial repeating ballista must not receive target-specific combat multipliers");
  assert.equal(ballistaDefinition.stats.attack, 84,
    "ballista's superior attack must come from its intrinsic base stats");
  const ballistaBaseInput = makeInput({
    commandType: "raid", attackerUnit: "archer", attackerCount: 10,
    defenderUnit: "ram", defenderCount: 10,
  });
  const ballistaStatInput = withSnapshotHash({
    ...ballistaBaseInput,
    attackerStacks: [{
      ...ballistaBaseInput.attackerStacks[0],
      sourceUnitId: "imperial_ancient_repeating_ballista",
      combatStats: {
        atk: String(ballistaDefinition.stats.attack),
        defInf: String(ballistaDefinition.stats.infantryDefense),
        defCav: String(ballistaDefinition.stats.cavalryDefense),
        spd: String(ballistaDefinition.stats.speed),
        carry: String(ballistaDefinition.stats.carry),
        food: String(ballistaDefinition.stats.foodUpkeep),
      },
    }],
  });
  const ballistaStatResult = resolver.resolveCombat(ballistaStatInput);
  const ordinaryArcherResult = resolver.resolveCombat(ballistaBaseInput);
  assert.equal(ballistaStatResult.attackPowerQ, ordinaryArcherResult.attackPowerQ * 147n / 100n,
    "ballista advantage must come from its 1.4x intrinsic attack stat and the shared 1.05 eastern archer passive, never a target matchup multiplier");

  const houseDefenseBase = makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 10,
    defenderUnit: "spearman", defenderCount: 10,
  });
  const houseDefenseInput = withSnapshotHash({
    ...houseDefenseBase,
    territory: {
      ...houseDefenseBase.territory,
      localGarrison: [{
        ...makeStack("house-defender", "defender", "cavalry", 10, "garrison"),
        sourceUnitId: "house_special_03",
        combatStats: specialUnits.getHouseSpecialUnitDefinition("house_special_03").stats,
      }],
    },
  });
  const houseDefense = resolver.resolveCombat(houseDefenseInput);
  assert.equal(houseDefense.defensePowerQ, 150_000_000n,
    "Combat V2 must use house_special_03's canonical 15 infantry-defense value");

  const houseCarryInput = makeInput({
    commandType: "raid", attackerUnit: "cavalry", attackerCount: 10,
    defenderUnit: "spearman", defenderCount: 0,
    attackerStacks: [{
      ...makeStack("house-carrier", "attacker", "cavalry", 10, "marching"),
      sourceUnitId: "house_special_03",
      combatStats: specialUnits.getHouseSpecialUnitDefinition("house_special_03").stats,
    }],
    lootableResourcesQ: { wood: 2_000n * Q, stone: 0n, iron: 0n, food: 0n, gold: 0n },
  });
  const houseCarry = resolver.resolveCombat(houseCarryInput);
  assert.equal(houseCarry.lootQ.wood, 600n * Q,
    "Combat V2 loot capacity must use house_special_03's canonical 60 carry stat");

  const lawrenceStats = specialUnits.getHouseSpecialUnitDefinition("house_special_02").stats;
  const lawrenceCarryInput = makeInput({
    commandType: "raid", attackerUnit: "cavalry", attackerCount: 10,
    defenderUnit: "spearman", defenderCount: 0,
    attackerStacks: [{
      ...makeStack("lawrence-carrier", "attacker", "cavalry", 10, "marching"),
      sourceUnitId: "house_special_02",
      combatStats: lawrenceStats,
    }],
    lootableResourcesQ: { wood: 5_000n * Q, stone: 0n, iron: 0n, food: 0n, gold: 0n },
  });
  const lawrenceCarry = resolver.resolveCombat(lawrenceCarryInput);
  assert.equal(lawrenceCarry.lootQ.wood, 1_800n * Q,
    "S4 must multiply Lawrence's 120 carry by 1.5 during raids");

  const crowellStats = specialUnits.getHouseSpecialUnitDefinition("house_special_18").stats;
  const crowellBaseInput = makeInput({
    commandType: "raid", attackerUnit: "archer", attackerCount: 10,
    defenderUnit: "spearman", defenderCount: 10,
    attackerStacks: [{
      ...makeStack("crowell-base", "attacker", "archer", 10, "marching"),
      combatStats: crowellStats,
    }],
  });
  const crowellRaidInput = withSnapshotHash({
    ...crowellBaseInput,
    attackerStacks: [{
      ...crowellBaseInput.attackerStacks[0],
      sourceUnitId: "house_special_18",
    }],
  });
  const crowellBaseResult = resolver.resolveCombat(crowellBaseInput);
  const crowellRaidResult = resolver.resolveCombat(crowellRaidInput);
  const baseCrowellLosses = crowellBaseResult.casualties.find((entry) => entry.stackId === "crowell-base").losses;
  const specialCrowellLosses = crowellRaidResult.casualties.find((entry) => entry.stackId === "crowell-base").losses;
  assert.equal(specialCrowellLosses, Math.floor(baseCrowellLosses * 0.8),
    "S3 must reduce Crowell raid casualties by 20% without changing other raid rules");



  const g02Input = makeGoldenInput({
    commandType: "raid", attackers: [["spearman", 10], ["archer", 5]],
    defenders: [["spearman", 8], ["cavalry", 2]],
  });
  const g02InputBefore = canonical.canonicalJson(g02Input);
  const g02 = resolver.resolveCombat(g02Input);
  assert.equal(canonical.canonicalJson(g02Input), g02InputBefore,
    "combat resolution must not mutate its immutable input snapshot");
  const { snapshotHash: _g02Hash, ...g02Body } = g02Input;
  const g02ReorderedInput = withSnapshotHash({
    ...g02Body,
    command: {
      ...g02Body.command,
      participantCommandIds: [...g02Body.command.participantCommandIds].reverse(),
    },
    attackerStacks: [...g02Body.attackerStacks].reverse(),
    territory: {
      ...g02Body.territory,
      localGarrison: [...g02Body.territory.localGarrison].reverse(),
    },
    fieldSupportStacks: [...g02Body.fieldSupportStacks].reverse(),
  });
  const g02Reordered = resolver.resolveCombat(g02ReorderedInput);
  assert.equal(g02Reordered.canonicalOutputHash, g02.canonicalOutputHash,
    "input array ordering must not change the canonical battle result");
  assert.equal(g02Reordered.snapshotHash, g02.snapshotHash,
    "semantically identical stack ordering must produce the same canonical snapshot hash");
  assert.equal(g02.resultCode, "attacker_win");
  assert.equal(g02.casualties.find((item) => item.stackId === "ga-1").losses, 1);
  assert.equal(g02.casualties.find((item) => item.stackId === "ga-2").losses, 1);
  assert.equal(g02.casualties.find((item) => item.stackId === "gd-1").losses, 3);
  assert.equal(g02.casualties.find((item) => item.stackId === "gd-2").losses, 1);

  const g03 = resolver.resolveCombat(makeGoldenInput({
    commandType: "skirmish", attackers: [["spearman", 10], ["archer", 5]],
    defenders: [["spearman", 8], ["cavalry", 2]],
  }));
  assert.equal(g03.casualties.find((item) => item.stackId === "ga-1").losses, 1);
  assert.equal(g03.casualties.find((item) => item.stackId === "ga-2").losses, 1);
  assert.equal(g03.casualties.find((item) => item.stackId === "gd-1").losses, 2);
  assert.equal(g03.casualties.find((item) => item.stackId === "gd-2").losses, 0);

  const guardianBattle = resolver.resolveCombat(makeGoldenInput({
    commandType: "raid", attackers: [["spearman", 100]],
    defenders: [["imperial_guard", 20]],
  }));
  const guardianCasualty = guardianBattle.casualties.find((item) => item.stackId === "gd-1");
  assert.equal(guardianCasualty.unitId, "imperial_guard",
    "ancient guardians must resolve as a dedicated canonical V2 combat unit");
  assert.equal(guardianCasualty.initial, 20);
  assert.ok(parameters.COMBAT_UNIT_IDS.includes("imperial_guard"));
  const g04 = resolver.resolveCombat(makeGoldenInput({
    commandType: "assault", attackers: [["spearman", 10], ["archer", 5]],
    defenders: [["spearman", 8], ["cavalry", 2]],
  }));
  assert.equal(g04.resultCode, "attacker_win");
  assert.equal(g04.casualties.find((item) => item.stackId === "ga-1").losses, 3);
  assert.equal(g04.casualties.find((item) => item.stackId === "ga-2").losses, 2);
  assert.equal(g04.casualties.find((item) => item.stackId === "gd-1").losses, 8);
  assert.equal(g04.casualties.find((item) => item.stackId === "gd-2").losses, 2);

  const raid = resolver.resolveCombat(makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 9,
    defenderUnit: "spearman", defenderCount: 7,
  }));
  assert.match(raid.canonicalOutputHash, /^[0-9a-f]{64}$/);
  assert.equal(raid.attackPowerQ, 315_000_000n);
  assert.equal(raid.defensePowerQ, 315_000_000n);
  assert.equal(raid.resultCode, "equal_exchange");
  assert.equal(raid.casualties.find((item) => item.stackId === "a-1").losses, 2);
  assert.equal(raid.casualties.find((item) => item.stackId === "d-1").losses, 1);

  const skirmish = resolver.resolveCombat(makeInput({
    commandType: "skirmish", attackerUnit: "ram", attackerCount: 100,
    defenderUnit: "ram", defenderCount: 90, wallLevel: 5, supportDefender: true,
  }));
  assert.equal(skirmish.attackPowerQ, 1_800_000_000n);
  assert.equal(skirmish.defensePowerQ, 1_800_000_000n);
  assert.equal(skirmish.resultCode, "even_skirmish");
  assert.equal(skirmish.casualties.find((item) => item.stackId === "a-1").losses, 22);
  assert.equal(skirmish.casualties.find((item) => item.stackId === "d-1").losses, 20);
  assert.equal(skirmish.wallDamage, 1);
  assert.equal(skirmish.loyaltyDamage, 0);
  assert.equal(skirmish.captureEligible, false);


  const assaultDraw = resolver.resolveCombat(makeInput({
    commandType: "assault", attackerUnit: "spearman", attackerCount: 9,
    defenderUnit: "spearman", defenderCount: 7,
  }));
  assert.equal(assaultDraw.resultCode, "draw");
  assert.equal(assaultDraw.casualties.reduce((total, item) => total + item.losses, 0), 0);
  assert.equal(assaultDraw.wallDamage, 0);
  assert.equal(assaultDraw.loyaltyDamage, 0);
  assert.equal(assaultDraw.captureEligible, false);

  const unopposedRaid = resolver.resolveCombat(makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 2,
    defenderUnit: "spearman", defenderCount: 0,
    lootableResourcesQ: { wood: 30n * Q, stone: 0n, iron: 0n, food: 0n, gold: 0n },
  }));
  assert.equal(unopposedRaid.resultCode, "unopposed");
  assert.equal(unopposedRaid.lootQ.wood, 30n * Q);

  const proportionalLoot = resolver.resolveCombat(makeInput({
    commandType: "raid", attackerUnit: "archer", attackerCount: 4,
    defenderUnit: "spearman", defenderCount: 0,
    lootableResourcesQ: { wood: 50n * Q, stone: 0n, iron: 0n, food: 50n * Q, gold: 100n * Q },
  }));
  assert.equal(proportionalLoot.lootQ.gold, 50n * Q);
  assert.equal(proportionalLoot.lootQ.food, 25n * Q);
  assert.equal(proportionalLoot.lootQ.wood, 25n * Q);

  const boundedRaid = resolver.resolveCombat(makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 9,
    defenderUnit: "spearman", defenderCount: 7,
  }));
  assert.equal(boundedRaid.casualties.find((item) => item.stackId === "a-1").losses, 2);
  assert.equal(boundedRaid.casualties.find((item) => item.stackId === "d-1").losses, 1);

  const siege = resolver.resolveCombat(makeInput({
    commandType: "assault", attackerUnit: "ram", attackerCount: 20,
    defenderUnit: "spearman", defenderCount: 0, wallLevel: 5, loyalty: 60,
    attackerStacks: [
      makeStack("ram-stack", "attacker", "ram", 20, "marching"),
      makeStack("catapult-stack", "attacker", "catapult", 20, "marching"),
    ],
    localBuildings: { farm: 4, barracks: 4 },
  }));
  assert.equal(siege.wallDamage, 1);
  const ardenStats = specialUnits.getHouseSpecialUnitDefinition("house_special_12").stats;
  const ardenSiege = resolver.resolveCombat(makeInput({
    commandType: "assault", attackerUnit: "ram", attackerCount: 72,
    defenderUnit: "spearman", defenderCount: 0, wallLevel: 5,
    attackerStacks: [{
      ...makeStack("arden-ram", "attacker", "ram", 72, "marching"),
      sourceUnitId: "house_special_12",
      combatStats: ardenStats,
    }],
  }));
  assert.equal(ardenSiege.wallDamage, 4,
    "Arden S6 must use its 3.6 wall-damage divisor instead of the standard 4.0");
  assert.equal(siege.selectedBuildingId, "barracks");
  assert.equal(siege.buildingDamage, 1);
  assert.equal(siege.loyaltyDamage, 40);
  assert.equal(siege.loyaltyAfter, 20);
  assert.equal(siege.captureEligible, false);

  const assaultCaptureCandidate = resolver.resolveCombat(makeInput({
    commandType: "assault", attackerUnit: "spearman", attackerCount: 20,
    defenderUnit: "spearman", defenderCount: 7, loyalty: 0,
  }));
  assert.equal(assaultCaptureCandidate.resultCode, "attacker_win");
  assert.equal(assaultCaptureCandidate.casualties.find((item) => item.stackId === "d-1").survivors, 0);


  const initialTerritory = {
    territoryId: "target", ownerFactionId: "defender", loyalty: 100,
    loyaltyRecoveryProgressSecondsQ: 0n,
    localGarrison: [makeStack("d-1", "defender", "spearman", 7, "garrison")],
    localBuildings: {}, wallLevel: 0,
    captureProtection: { protected: false, reason: null, source: null },
    occupation: null, visualTerrainId: "plain", combatTerrainId: "plains",
  };
  const initialAttacker = makeStack("a-1", "attacker", "spearman", 12, "garrison");
  const zeroResources = { wood: 0n, stone: 0n, iron: 0n, food: 0n, gold: 0n };
  const fullResources = { wood: 100n * Q, stone: 100n * Q, iron: 100n * Q, food: 100n * Q, gold: 100n * Q };
  const factionAccount = (factionId, resourcesQ) => ({
    factionId, resourcesQ, reservedResourcesQ: zeroResources,
  });
  const initialWorld = {
    revision: 0,
    factions: {
      attacker: factionAccount("attacker", fullResources),
      defender: factionAccount("defender", fullResources),
    },
    territories: {
      "attacker-home": {
        ...initialTerritory, territoryId: "attacker-home", ownerFactionId: "attacker",
        localGarrison: [initialAttacker],
      },
      target: initialTerritory,
    },
    unitStacks: { "a-1": initialAttacker, "d-1": initialTerritory.localGarrison[0] },
    reservations: {}, territoryLocks: {}, appliedBattles: {}, chronicle: [],
  };
  const reservedWorld = settlement.reserveCombatStacks(initialWorld, "settle-test", ["a-1"]);
  assert.equal(reservedWorld.unitStacks["a-1"].state, "reserved");
  assert.equal(reservedWorld.territories["attacker-home"].localGarrison.length, 0);
  assert.throws(() => settlement.reserveCombatStacks(reservedWorld, "other-command", ["a-1"]));
  const settlementInput = withSnapshotHash({
    battleId: "settle-test",
    command: {
      commandId: "settle-test", ownerFactionId: "attacker", commandType: "raid",
      targetTerritoryId: "target", originTerritoryId: "attacker-home", arrivalGameSecondQ: 0n,
      participantCommandIds: [],
    },
    attackerStacks: [reservedWorld.unitStacks["a-1"]],
    territory: reservedWorld.territories.target,
    fieldSupportStacks: [],
    lootableResourcesQ: fullResources,
    rulesetVersion: "eldoria-combat/1", balanceParameterVersion: "eldoria-balance/2",
  });
  const settlementResult = resolver.resolveCombat(settlementInput);
  assert.equal(settlementResult.resultCode, "attacker_win");
  assert.ok(Object.values(settlementResult.lootQ).some((amount) => amount > 0n),
    "winning raid fixture must produce non-zero loot so transfer assertions are meaningful");
  const duplicateParticipantInput = withSnapshotHash({
    ...settlementInput,
    fieldSupportStacks: [...settlementInput.attackerStacks],
  });
  assert.throws(
    () => settlement.applyCombatResult(reservedWorld, duplicateParticipantInput, settlementResult),
    /duplicate participant stack ID/,
  );
  const lockedWorld = settlement.lockCombatTerritory(reservedWorld, "target", "settle-test").state;
  assert.throws(() => settlement.lockCombatTerritory(lockedWorld, "target", "other-battle"));
  const applied = settlement.applyCombatResult(lockedWorld, settlementInput, settlementResult);
  assert.equal(applied.idempotent, false);
  assert.equal(
    applied.state.unitStacks["a-1"].quantity,
    settlementResult.casualties.find((row) => row.stackId === "a-1").survivors,
  );
  assert.equal(applied.state.unitStacks["a-1"].state, "returning");
  assert.equal(
    applied.state.unitStacks["d-1"].quantity,
    settlementResult.casualties.find((row) => row.stackId === "d-1").survivors,
  );
  assert.equal(
    applied.state.territories.target.localGarrison[0].quantity,
    settlementResult.casualties.find((row) => row.stackId === "d-1").survivors,
  );
  for (const resource of Object.keys(fullResources)) {
    assert.equal(
      applied.state.factions.defender.resourcesQ[resource],
      fullResources[resource] - settlementResult.lootQ[resource],
      `defender ${resource} loot debit must be applied exactly once`,
    );
    assert.equal(
      applied.state.factions.attacker.resourcesQ[resource],
      fullResources[resource] + settlementResult.lootQ[resource],
      `attacker ${resource} loot credit must be applied exactly once`,
    );
  }
  assert.equal(applied.state.territoryLocks.target, undefined);
  assert.equal(Object.keys(applied.state.reservations).length, 0);
  assert.equal(applied.state.chronicle.length, 1);
  assert.deepEqual(applied.state.chronicle[0], consumers.toCombatChronicleEvent(settlementInput, settlementResult));
  assert.equal(applied.state.revision, lockedWorld.revision + 1);
  const duplicateApply = settlement.applyCombatResult(applied.state, settlementInput, settlementResult);
  assert.equal(duplicateApply.idempotent, true);
  assert.equal(duplicateApply.state.revision, applied.state.revision);
  assert.equal(
    duplicateApply.state.factions.attacker.resourcesQ.wood,
    applied.state.factions.attacker.resourcesQ.wood,
    "duplicate battle application must not credit raid loot twice",
  );
  assert.equal(
    duplicateApply.state.factions.defender.resourcesQ.wood,
    applied.state.factions.defender.resourcesQ.wood,
    "duplicate battle application must not debit the defender twice",
  );

  const releasedWorld = settlement.releaseCombatReservations(reservedWorld, "settle-test");
  assert.equal(releasedWorld.unitStacks["a-1"].state, "garrison");
  assert.equal(releasedWorld.territories["attacker-home"].localGarrison.length, 1);
  const beforeFailedApply = canonical.canonicalJson(reservedWorld);
  assert.throws(() => settlement.applyCombatResult(reservedWorld, settlementInput, settlementResult));
  assert.equal(canonical.canonicalJson(reservedWorld), beforeFailedApply);

  const captureTerritory = {
    ...initialTerritory, loyalty: 0,
  };
  const captureAttacker = makeStack("capture-a", "attacker", "spearman", 20, "garrison");
  const captureWorld = {
    ...initialWorld,
    factions: { ...initialWorld.factions },
    territories: {
      "attacker-home": {
        ...initialWorld.territories["attacker-home"], localGarrison: [captureAttacker],
      },
      target: captureTerritory,
    },
    unitStacks: { "capture-a": captureAttacker, "d-1": captureTerritory.localGarrison[0] },
    reservations: {}, territoryLocks: {}, appliedBattles: {}, chronicle: [],
  };
  const captureReserved = settlement.reserveCombatStacks(captureWorld, "capture-test", ["capture-a"]);
  const captureInput = withSnapshotHash({
    battleId: "capture-test",
    command: {
      commandId: "capture-test", ownerFactionId: "attacker", commandType: "assault",
      targetTerritoryId: "target", originTerritoryId: "attacker-home", arrivalGameSecondQ: 12_000_000n,
      participantCommandIds: [],
    },
    attackerStacks: [captureReserved.unitStacks["capture-a"]],
    territory: captureReserved.territories.target,
    fieldSupportStacks: [],
    lootableResourcesQ: fullResources,
    rulesetVersion: "eldoria-combat/1", balanceParameterVersion: "eldoria-balance/2",
  });
  const captureResult = resolver.resolveCombat(captureInput);
  assert.equal(captureResult.captureEligible, true);
  const captureLocked = settlement.lockCombatTerritory(captureReserved, "target", "capture-test").state;
  const captureApplied = settlement.applyCombatResult(captureLocked, captureInput, captureResult);
  assert.equal(captureApplied.state.territories.target.ownerFactionId, "attacker");
  assert.equal(captureApplied.state.territories.target.localGarrison.length, 0);
  assert.equal(captureApplied.state.territories.target.occupation.occupyingFactionId, "attacker");
  assert.equal(captureApplied.state.unitStacks["capture-a"].state, "occupying");
  assert.equal(captureApplied.state.unitStacks["d-1"].state, "disbanded");
  const duplicateCaptureApply = settlement.applyCombatResult(captureApplied.state, captureInput, captureResult);
  assert.equal(duplicateCaptureApply.idempotent, true);
  assert.equal(duplicateCaptureApply.state.revision, captureApplied.state.revision);
  assert.equal(duplicateCaptureApply.state.chronicle.length, captureApplied.state.chronicle.length);


  const consumerInput = makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 9,
    defenderUnit: "spearman", defenderCount: 7,
  });
  const consumerResult = resolver.resolveCombat(consumerInput);
  const consumerBundle = consumers.buildCombatConsumerBundle(
    consumerInput, consumerResult, ["defender", "attacker"], { saveSchemaVersion: 3 }, "applied",
  );
  assert.equal(consumerBundle.report.battleId, consumerResult.battleId);
  assert.equal(consumerBundle.report.canonicalOutputHash, consumerResult.canonicalOutputHash);
  assert.equal(consumerBundle.report.captureApplied, false);
  assert.equal(consumerBundle.report.worldGenerationVersion, "eldoria-world/1");
  assert.equal(consumerBundle.replay.saveSchemaVersion, 3);
  assert.equal(consumerBundle.replay.worldGenerationVersion, "eldoria-world/1");
  assert.equal(consumerBundle.chronicle.eventType, "combat_resolved");
  assert.equal(consumerBundle.chronicle.battleId, consumerResult.battleId);
  assert.equal(consumerBundle.chronicle.worldGenerationVersion, "eldoria-world/1");
  assert.equal(consumerBundle.chronicle.snapshotHash, consumerResult.snapshotHash);
  assert.equal(consumerBundle.chronicle.canonicalOutputHash, consumerResult.canonicalOutputHash);
  assert.equal(consumerBundle.aiOutcomes.find((outcome) => outcome.factionId === "attacker").ownLosses, 2);
  assert.equal(consumerBundle.aiOutcomes.find((outcome) => outcome.factionId === "attacker").worldGenerationVersion, "eldoria-world/1");
  assert.equal(consumerBundle.aiOutcomes.find((outcome) => outcome.factionId === "attacker").opposingLosses, 1);
  assert.equal(consumerBundle.aiOutcomes.find((outcome) => outcome.factionId === "defender").ownLosses, 1);
  assert.equal(consumerBundle.aiOutcomes.find((outcome) => outcome.factionId === "defender").opposingLosses, 2);
  const replayJson = consumers.serializeCombatReplayRecord(consumerBundle.replay);
  const replayRoundTrip = consumers.deserializeCombatReplayRecord(replayJson);
  assert.equal(replayRoundTrip.result.canonicalOutputHash, consumerResult.canonicalOutputHash);
  assert.equal(consumers.verifyCombatReplayRecord(replayRoundTrip).canonicalOutputHash, consumerResult.canonicalOutputHash);

  const vassalInput = makeInput({
    commandType: "vassal_strike", attackerUnit: "spearman", attackerCount: 9,
    defenderUnit: "spearman", defenderCount: 7,
    attackerStacks: [
      { ...makeStack("overlord-stack", "attacker", "spearman", 9, "marching"), commandId: "cmd-test" },
      { ...makeStack("vassal-stack", "vassal", "spearman", 3, "marching"), commandId: "cmd-test" },
    ],
  });
  const vassalResult = resolver.resolveCombat(vassalInput);
  const vassalAI = consumers.toCombatAIOutcome(vassalInput, vassalResult, "vassal");
  const aiEvaluation = consumers.evaluateCombatForAI(vassalInput, "vassal");
  assert.equal(aiEvaluation.result.canonicalOutputHash, vassalResult.canonicalOutputHash);
  assert.equal(aiEvaluation.outcome.ownLosses, vassalAI.ownLosses);
  assert.equal(vassalAI.isAttackerSide, true);
  assert.equal(vassalAI.won, true);
  assert.equal(vassalAI.captureEligible, false);
  assert.equal(vassalAI.lootQ.gold, 0n);
  assert.equal(vassalAI.friendlyLosses,
    vassalResult.casualties.find((row) => row.stackId === "overlord-stack").losses);

  assert.match(consumers.combatConsumerBundleHash(consumerBundle), /^[0-9a-f]{64}$/);
  assert.throws(() => consumers.verifyCombatReplayRecord({
    ...consumerBundle.replay, canonicalOutputHash: "0".repeat(64),
  }));


  const losslessTree = losslessJson.parseLosslessJson('{"precise":9007199254740993.125,"exponent":1.25e-6,"items":[0,-0,3]}');
  assert.equal(losslessTree.precise.raw, "9007199254740993.125");
  assert.equal(losslessTree.exponent.raw, "1.25e-6");
  assert.equal(losslessJson.nonNegativeDecimalTokenToQ(losslessTree.exponent).valueQ, 1n);
  assert.equal(losslessJson.nonNegativeDecimalTokenToQ(
    losslessJson.parseLosslessJson('0.0000005'), 
  ).valueQ, 0n);
  assert.equal(losslessJson.nonNegativeDecimalTokenToQ(
    losslessJson.parseLosslessJson('0.0000015'),
  ).valueQ, 2n);
  assert.equal(losslessJson.nonNegativeDecimalTokenToQ(
    losslessJson.parseLosslessJson('0.0000025'),
  ).valueQ, 2n);
  assert.equal(losslessJson.decimalTokenToSafeInteger(
    losslessJson.parseLosslessJson('1e3'), "safe integer",
  ), 1000);
  assert.throws(() => losslessJson.parseLosslessJson('{"duplicate":1,"duplicate":2}'));
  assert.throws(() => losslessJson.nonNegativeDecimalTokenToQ(losslessJson.parseLosslessJson('-0.1')));

  const migrationWorld = worldGen.generateWorld("migration-fixture", {
    width: 2, height: 2, villageCount: 0, ruinCount: 0, aiFactionCount: 0,
  });
  const migrationTilesJson = JSON.stringify(migrationWorld.tiles.map((tile) => ({ ...tile, ownerFactionId: tile.x === 0 && tile.y === 0 ? "f1" : null })));
  const rawV3Save = `{"format":"eldoria-save","version":3,"savedAt":"2026-12-13T00:00:00.000Z","state":{"schemaVersion":3,"worldSeed":"migration-fixture","worldWidth":2,"worldHeight":2,"elapsedSeconds":123.125,"factions":[{"id":"f1","name":"Faction One","resources":{"wood":0.0000005,"stone":1.2345675,"iron":100,"food":0,"gold":10},"units":{"spearman":10,"archer":4,"heavy_cavalry":2,"siege_engine":1},"buildings":{"wall":2,"barracks":1,"farm":3,"stable":1}}],"marches":[{"id":"legacy-march-1","units":{"spearman":1}}],"territories":[{"id":"t1","ownerFactionId":"f1","position":{"x":0,"y":0},"kind":"capital"}],"worldTiles":${migrationTilesJson},"chronicle":[]}}`;
  const migrationConfig = {
    worldGenerationVersion: "eldoria-world/1",
    territoryInitialStates: {
      t1: {
        loyalty: 75,
        loyaltyRecoveryProgressSecondsQ: 0n,
        localGarrison: [{
          stackId: "migration-garrison-1", ownerFactionId: "f1", unitId: "spearman",
          quantity: 3, sourceTerritoryId: "t1", currentLocation: { x: 0, y: 0 }, state: "garrison",
        }],
        localBuildings: { barracks: 1 },
        wallLevel: 1,
        captureProtection: { protected: false, reason: null, source: null },
        occupation: null,
      },
    },
  };
  const migration = migrationPreview.previewV3CombatMigration(rawV3Save, migrationConfig);
  assert.equal(migration.status, "ready_for_approval");
  assert.equal(migration.actualMigrationApplied, false);
  assert.equal(migration.originalPayloadUnchanged, true);
  assert.equal(migration.sourcePayloadHash, canonical.sha256Hex(rawV3Save));
  assert.equal(migration.legacyMarchCount, 1);
  assert.deepEqual(migration.projection.legacyMarchIds, ["legacy-march-1"]);
  assert.equal(migration.projection.elapsedGameSecondsQ, 123_125_000n);
  assert.equal(migration.projection.combatWorld.factions.f1.resourcesQ.wood, 0n);
  assert.equal(migration.projection.combatWorld.factions.f1.resourcesQ.stone, 1_234_568n);
  // D5: preserve every v3 unit ID in the compatibility reserve and make
  // all conversions explicit; the generic siege engine requires a user choice.
  assert.equal(migration.projection.legacyUnitReserveByFaction.f1.spearman, 7);
  assert.equal(migration.projection.legacyUnitReserveByFaction.f1.archer, 4);
  assert.equal(migration.projection.legacyUnitReserveByFaction.f1.heavy_cavalry, 2);
  assert.equal(migration.projection.legacyUnitReserveByFaction.f1.siege_engine, 1);
  assert.deepEqual(legacyUnitCompatibility.LEGACY_V3_UNIT_COMPATIBILITY, {
    spearman: { kind: "direct", combatUnitId: "spearman" },
    archer: { kind: "direct", combatUnitId: "archer" },
    heavy_cavalry: { kind: "direct", combatUnitId: "cavalry" },
    siege_engine: { kind: "requires_choice", candidates: ["ram", "catapult"] },
  });
  assert.equal(legacyUnitCompatibility.resolveLegacyV3UnitCompatibility("spearman"), "spearman");
  assert.equal(legacyUnitCompatibility.resolveLegacyV3UnitCompatibility("archer"), "archer");
  assert.equal(legacyUnitCompatibility.resolveLegacyV3UnitCompatibility("heavy_cavalry"), "cavalry");
  assert.equal(legacyUnitCompatibility.resolveLegacyV3UnitCompatibility("siege_engine"), null,
    "legacy siege engine must not be guessed as ram or catapult");
  assert.equal(legacyUnitCompatibility.resolveLegacyV3UnitCompatibility("siege_engine", "ram"), "ram");
  assert.equal(legacyUnitCompatibility.resolveLegacyV3UnitCompatibility("siege_engine", "catapult"), "catapult");
  assert.throws(() => legacyUnitCompatibility.resolveLegacyV3UnitCompatibility("siege_engine", "spearman"),
    /explicit ram or catapult choice/);
  assert.equal(migration.projection.legacyFactionBuildingsByFaction.f1.barracks, 0);
  assert.equal(migration.projection.legacyFactionBuildingsByFaction.f1.wall, 1);
  assert.equal(migration.projection.combatWorld.territories.t1.localGarrison[0].quantity, 3);
  assert.equal(migration.projection.worldGenerationVersion, "eldoria-world/1");
  assert.equal(migration.migrationId,
    migrationPreview.previewV3CombatMigration(rawV3Save, migrationConfig).migrationId);
  const blockedMigration = migrationPreview.previewV3CombatMigration(rawV3Save);
  assert.equal(blockedMigration.status, "blocked");
  assert.equal(blockedMigration.projection, undefined);
  assert.equal(blockedMigration.actualMigrationApplied, false);
  const excessiveGarrison = {
    ...migrationConfig,
    territoryInitialStates: {
      ...migrationConfig.territoryInitialStates,
      t1: {
        ...migrationConfig.territoryInitialStates.t1,
        localGarrison: [{
          ...migrationConfig.territoryInitialStates.t1.localGarrison[0], quantity: 99,
        }],
      },
    },
  };
  assert.equal(migrationPreview.previewV3CombatMigration(rawV3Save, excessiveGarrison).status, "blocked");
  // G3: stage v4 as a verified sidecar; never overwrite the active v3 save.
  const migrationStorage = new Map([["eldoria:save:v1", rawV3Save]]);
  const storageAdapter = {
    getItem: (key) => migrationStorage.get(key) ?? null,
    setItem: (key, value) => migrationStorage.set(key, value),
    removeItem: (key) => migrationStorage.delete(key),
  };
  const staged = migrationApply.stageV3CombatMigration(
    rawV3Save, "eldoria:save:v1", migration, storageAdapter,
  );
  assert.equal(staged.status, "staged");
  assert.equal(storageAdapter.getItem("eldoria:save:v1"), rawV3Save);
  assert.equal(storageAdapter.getItem(staged.backupKey), rawV3Save);
  const stagedArchive = JSON.parse(storageAdapter.getItem(staged.archiveKey));
  assert.equal(stagedArchive.activation, "staged_not_active");
  assert.equal(stagedArchive.sourcePayloadHash, canonical.sha256Hex(rawV3Save));
  assert.equal(stagedArchive.projectionHash, canonical.sha256Hex(stagedArchive.projectionCanonicalJson));
  assert.equal(
    migrationApply.stageV3CombatMigration(rawV3Save, "eldoria:save:v1", migration, storageAdapter).status,
    "already_staged",
  );
  assert.throws(() => migrationApply.stageV3CombatMigration(
    rawV3Save + " ", "eldoria:save:v1", migration, storageAdapter,
  ), /changed after preview/);
  const blockedPreview = migrationPreview.previewV3CombatMigration(rawV3Save);
  assert.throws(() => migrationApply.stageV3CombatMigration(
    rawV3Save, "eldoria:save:v1", blockedPreview, storageAdapter,
  ), /blocked/);
  migrationApply.discardStagedCombatMigration("eldoria:save:v1", migration.migrationId, storageAdapter);
  assert.equal(storageAdapter.getItem(staged.archiveKey), null);
  assert.equal(storageAdapter.getItem(staged.backupKey), rawV3Save);
  assert.equal(storageAdapter.getItem("eldoria:save:v1"), rawV3Save);


  // I8 deterministic property sweep: casualty conservation, bounds and replay stability.
  const propertyCommands = ["raid", "skirmish", "assault", "vassal_strike"];
  let propertyCases = 0;
  for (const commandType of propertyCommands) {
    for (let attackerCount = 1; attackerCount <= 12; attackerCount += 1) {
      for (let defenderCount = 0; defenderCount <= 12; defenderCount += 1) {
        const input = makeInput({
          commandType, attackerUnit: "spearman", attackerCount,
          defenderUnit: "spearman", defenderCount,
        });
        const result = resolver.resolveCombat(input);
        const replay = resolver.resolveCombat(input);
        assert.equal(result.canonicalOutputHash, replay.canonicalOutputHash);
        const seenStackIds = new Set();
        for (const casualty of result.casualties) {
          assert.equal(seenStackIds.has(casualty.stackId), false);
          seenStackIds.add(casualty.stackId);
          assert.ok(Number.isSafeInteger(casualty.initial) && casualty.initial >= 0);
          assert.ok(Number.isSafeInteger(casualty.losses) && casualty.losses >= 0);
          assert.ok(Number.isSafeInteger(casualty.survivors) && casualty.survivors >= 0);
          assert.equal(casualty.losses + casualty.survivors, casualty.initial);
          if (casualty.stackId === "a-1") assert.ok(casualty.initial === attackerCount);
          if (casualty.stackId === "d-1") assert.ok(casualty.initial === defenderCount);
        }
        assert.ok(result.casualties.reduce((sum, casualty) => sum + casualty.losses, 0) <= attackerCount + defenderCount);
        assert.ok(result.wallDamage >= 0 && result.buildingDamage >= 0 && result.loyaltyDamage >= 0);
        assert.ok(result.loyaltyAfter >= 0 && result.loyaltyAfter <= 100);
        assert.equal(result.captureApplied, false);
        propertyCases += 1;
      }
    }
  }
  assert.equal(propertyCases, 4 * 12 * 13);

  // I8 bounded performance fixture: 1,000 stacks on each side.
  const performanceAttackers = Array.from({ length: 1_000 }, (_, index) =>
    makeStack(`perf-a-${String(index).padStart(4, "0")}`, "attacker", "spearman", 1, "marching"));
  const performanceDefenders = Array.from({ length: 1_000 }, (_, index) =>
    makeStack(`perf-d-${String(index).padStart(4, "0")}`, "defender", "spearman", 1, "garrison"));
  const performanceInput = withSnapshotHash({
    battleId: "performance-1000-stacks", command: {
      commandId: "performance-1000-stacks", ownerFactionId: "attacker", commandType: "raid",
      targetTerritoryId: "target", originTerritoryId: "attacker-home", arrivalGameSecondQ: 0n,
      participantCommandIds: [],
    },
    attackerStacks: performanceAttackers,
    territory: {
      territoryId: "target", ownerFactionId: "defender", loyalty: 100,
      loyaltyRecoveryProgressSecondsQ: 0n, localGarrison: performanceDefenders,
      localBuildings: {}, wallLevel: 0,
      captureProtection: { protected: false, reason: null, source: null },
      occupation: null, visualTerrainId: "plain", combatTerrainId: "plains",
    },
    fieldSupportStacks: [],
    lootableResourcesQ: { wood: 0n, stone: 0n, iron: 0n, food: 0n, gold: 0n },
    rulesetVersion: "eldoria-combat/1", balanceParameterVersion: "eldoria-balance/2",
  });
  const performanceStartedAt = performance.now();
  const performanceResult = resolver.resolveCombat(performanceInput);
  const performanceElapsedMs = performance.now() - performanceStartedAt;
  assert.equal(performanceResult.casualties.length, 2_000);
  assert.match(performanceResult.canonicalOutputHash, /^[0-9a-f]{64}$/);
  assert.ok(performanceElapsedMs < 5_000,
    `1,000-stack-per-side resolver exceeded 5s: ${performanceElapsedMs.toFixed(1)}ms`);

  // S9: Stonehelm changes only its own settlement's local wall defense coefficient.
  const stonehelmDefinition = specialUnits.getHouseSpecialUnitDefinition("house_special_16");
  const stonehelmStack = {
    ...makeStack("stonehelm-wall", "defender", "catapult", 1, "garrison"),
    sourceUnitId: "house_special_16",
    combatStats: stonehelmDefinition.stats,
  };
  const standardCatapultStack = {
    ...makeStack("standard-wall", "defender", "catapult", 1, "garrison"),
    combatStats: stonehelmDefinition.stats,
  };
  const standardWallBase = resolver.resolveCombat(makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 10, defenderUnit: "catapult",
    defenderCount: 1, defenderStacks: [standardCatapultStack], wallLevel: 0,
  }));
  const standardWallOne = resolver.resolveCombat(makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 10, defenderUnit: "catapult",
    defenderCount: 1, defenderStacks: [standardCatapultStack], wallLevel: 1,
  }));
  const stonehelmWallBase = resolver.resolveCombat(makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 10, defenderUnit: "catapult",
    defenderCount: 1, defenderStacks: [stonehelmStack], wallLevel: 0,
  }));
  const stonehelmWallOne = resolver.resolveCombat(makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 10, defenderUnit: "catapult",
    defenderCount: 1, defenderStacks: [stonehelmStack], wallLevel: 1,
  }));
  assert.equal(standardWallOne.defensePowerQ - standardWallBase.defensePowerQ, 560_000n,
    "ordinary garrisons retain the 0.04 wall defense coefficient");
  assert.equal(stonehelmWallOne.defensePowerQ - stonehelmWallBase.defensePowerQ, 700_000n,
    "Stonehelm local garrisons use the 0.05 wall defense coefficient");
  const stonehelmSupportWall = resolver.resolveCombat(makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 10, defenderUnit: "catapult",
    defenderCount: 1, defenderStacks: [stonehelmStack], supportDefender: true, wallLevel: 1,
  }));
  const standardSupportWall = resolver.resolveCombat(makeInput({
    commandType: "raid", attackerUnit: "spearman", attackerCount: 10, defenderUnit: "catapult",
    defenderCount: 1, defenderStacks: [standardCatapultStack], supportDefender: true, wallLevel: 1,
  }));
  assert.equal(stonehelmSupportWall.defensePowerQ, standardSupportWall.defensePowerQ,
    "Stonehelm's wall coefficient must not be activated by field support outside the local garrison");

  // S7: the configured 0.90 snow marchSpeed applies to ordinary troops only.
  const movementFixture = {
    worldTiles: [
      { x: 0, y: 0, terrain: "grassland" },
      { x: 1, y: 0, terrain: "snowfield" },
      { x: 2, y: 0, terrain: "grassland" },
    ],
    factions: [{ id: "movement-test", relicEffects: [] }],
    territories: [{
      id: "movement-home", ownerFactionId: "movement-test", kind: "capital",
      position: { x: 0, y: 0 },
      combatState: { localGarrison: { spearman: 4, house_special_08: 4 } },
    }],
    marches: [],
  };
  const ordinarySnowMarch = march.dispatchMarch(movementFixture, {
    id: "ordinary-snow", factionId: "movement-test", destination: { x: 2, y: 0 }, units: { spearman: 1 },
  });
  const wolfheimSnowMarch = march.dispatchMarch(movementFixture, {
    id: "wolfheim-snow", factionId: "movement-test", destination: { x: 2, y: 0 }, units: { house_special_08: 1 },
  });
  const mixedSnowMarch = march.dispatchMarch(movementFixture, {
    id: "mixed-snow", factionId: "movement-test", destination: { x: 2, y: 0 },
    units: { spearman: 1, house_special_08: 1 },
  });
  const ordinaryTime = ordinarySnowMarch.marches[0].remainingSeconds;
  const wolfheimTime = wolfheimSnowMarch.marches[0].remainingSeconds;
  const mixedTime = mixedSnowMarch.marches[0].remainingSeconds;
  assert.ok(ordinaryTime > wolfheimTime, "ordinary units must pay the snow movement penalty");
  assert.equal(mixedTime, ordinaryTime, "a mixed march must not let one special unit remove the whole army's snow penalty");
  assert.equal(wolfheimTime, 400, "Wolfheim's all-special march ignores the 0.90 snow speed penalty");
  const plainFixture = {
    ...movementFixture,
    worldTiles: movementFixture.worldTiles.map((tile) => ({ ...tile, terrain: "grassland" })),
  };
  const ordinaryPlainMarch = march.dispatchMarch(plainFixture, {
    id: "ordinary-plain", factionId: "movement-test", destination: { x: 2, y: 0 }, units: { spearman: 1 },
  });
  const wolfheimPlainMarch = march.dispatchMarch(plainFixture, {
    id: "wolfheim-plain", factionId: "movement-test", destination: { x: 2, y: 0 }, units: { house_special_08: 1 },
  });
  assert.equal(ordinaryPlainMarch.marches[0].remainingSeconds, 1200,
    "ordinary spear movement speed must remain unchanged on unaffected terrain");
  assert.equal(wolfheimPlainMarch.marches[0].remainingSeconds, 400,
    "Wolfheim's intrinsic movement speed still applies on unaffected terrain");

  console.log("Combat V2 and terrain atlas deterministic generation, save migration-preview/staging, I8 property sweep and performance tests passed.");
} finally {
  rmSync(output, { recursive: true, force: true });
}
