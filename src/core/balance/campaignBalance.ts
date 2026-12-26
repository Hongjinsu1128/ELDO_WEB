/** Shared campaign balance; values are provisional pending multi-seed validation. */
export const CAMPAIGN_BALANCE = {
  start: {
    capitalPopulation: 100,
    resources: { wood: 250, stone: 250, iron: 150, food: 400, gold: 100 },
    storage: { wood: 1000, stone: 1000, iron: 1000, food: 1200, gold: 1000 },
    spearmen: 0,
  },
  production: { lumber_mill: 12, quarry: 10, iron_mine: 8, farm: 16 },
  gold: { populationPerGoldPerHour: 100, lordCastleGoldPerLevelPerHour: 5 },
  construction: { workHours: [1, 2, 5, 10, 20], secondsPerWorkHour: 60, costGrowth: 1.45 },
  populationPerBuildingLevel: { lumber_mill: 5, quarry: 5, iron_mine: 5, farm: 5, trading_post: 10, warehouse: 5, granary: 5, barracks: 10, stable: 15, siege_workshop: 15, wall: 5, legacy_hall: 15 },
} as const;
