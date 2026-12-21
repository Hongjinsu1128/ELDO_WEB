import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const { ALL_FAMILY_SPECIAL_UNITS, FAMILY_SPECIAL_UNITS, IMPERIAL_SPECIAL_UNITS,
    validateFamilySpecialUnits, getFamilyRegionModifiers, getRelicExcavationDurationSeconds } =
    await server.ssrLoadModule("/src/core/balance/familyUnits.ts");
  assert.equal(getRelicExcavationDurationSeconds({}), 3600,
    "ordinary victorious marches must excavate a relic in one game hour");
  assert.equal(getRelicExcavationDurationSeconds({ house_special_14: 1 }), 2880,
    "a victorious Barent S8 unit must reduce excavation time by exactly 20%");
  assert.equal(getRelicExcavationDurationSeconds({ house_special_14: 0 }), 3600,
    "a zero-count Barent unit must not accelerate excavation");
  assert.equal(getRelicExcavationDurationSeconds({ spearman: 10 }), 3600,
    "ordinary units must not receive the Barent excavation bonus");
  assert.equal(FAMILY_SPECIAL_UNITS.length, 18);
  assert.equal(IMPERIAL_SPECIAL_UNITS.length, 2);
  assert.equal(ALL_FAMILY_SPECIAL_UNITS.length, 20);
  assert.deepEqual(validateFamilySpecialUnits(), [],
    "all 18 family variants and two imperial legacy variants must satisfy the design constraints");
  assert.equal(new Set(FAMILY_SPECIAL_UNITS.map((unit) => unit.familyName)).size, 18);
  assert.equal(new Set(FAMILY_SPECIAL_UNITS.map((unit) => unit.unitName)).size, 18);
  assert.equal(FAMILY_SPECIAL_UNITS.filter((unit) => unit.specialRule !== null).length, 16);
  assert.equal(FAMILY_SPECIAL_UNITS[8].stats.cavalryDefense, 42,
    "Vasquez defense is clamped to the -40% class variation boundary");
  assert.equal(IMPERIAL_SPECIAL_UNITS[0].stats.attack, 126,
    "Aurelium attack is normalized to keep all stats within the class variation rule");
  assert.equal(IMPERIAL_SPECIAL_UNITS[1].stats.attack, 84,
    "repeating ballista attack is normalized to the +40% class variation boundary");
  assert.equal(getFamilyRegionModifiers("northwest", "cavalry").attack, 1.03);
  assert.equal(getFamilyRegionModifiers("northeast", "catapult").attack, 1.04);
  assert.equal(getFamilyRegionModifiers("southeast", "archer").speed, 1.05);
  process.stdout.write("Family special unit validation passed: 18 houses + 2 imperial legacies.\n");
} finally {
  await server.close();
}
