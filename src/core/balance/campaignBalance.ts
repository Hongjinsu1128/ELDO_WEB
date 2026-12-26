/** Shared campaign balance; values are provisional pending multi-seed validation. */
export const CAMPAIGN_BALANCE = {
  start: {
    capitalPopulation: 100,
    resources: { wood: 250, stone: 250, iron: 150, food: 400, gold: 100 },
    storage: { wood: 1000, stone: 1000, iron: 1000, food: 1200, gold: 1000 },
    spearmen: 0,
  },
  production: { lumber_mill: 30, quarry: 25, iron_mine: 20, farm: 40 },
  gold: { populationPerGoldPerHour: 100, lordCastleGoldPerLevelPerHour: 5 },
  construction: { workHours: [1, 2, 5, 10, 20], secondsPerWorkHour: 60, costGrowth: 1.45 },
  neutralVillages: [
    { weight: 7, population: 50, loyalty: 30, spearman: 5, archer: 0, cavalry: 0, wall: 0 },
    { weight: 6, population: 100, loyalty: 50, spearman: 10, archer: 5, cavalry: 0, wall: 0 },
    { weight: 4, population: 250, loyalty: 70, spearman: 20, archer: 10, cavalry: 0, wall: 0 },
    { weight: 2, population: 500, loyalty: 85, spearman: 40, archer: 20, cavalry: 5, wall: 1 },
    { weight: 1, population: 1000, loyalty: 100, spearman: 80, archer: 40, cavalry: 15, wall: 2 },
  ],
  populationPerBuildingLevel: { lumber_mill: 5, quarry: 5, iron_mine: 5, farm: 5, trading_post: 10, warehouse: 5, granary: 5, barracks: 10, stable: 15, siege_workshop: 15, wall: 5, legacy_hall: 15 },
} as const;
