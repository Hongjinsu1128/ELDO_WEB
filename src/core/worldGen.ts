import { HOUSE_LEGACY_DEFINITIONS } from "./constants";
import { getImperialSpecialUnitForLegacyId } from "./balance/familyUnits";
import { CLIMATE_ZONES } from "./types";
import type {
  ClimateZone,
  HouseLegacyDefinition,
  HouseLegacyId,
  ImperialLegacyDefinition,
} from "./types";

export type TerrainType =
  | "snowfield"
  | "tundra"
  | "coast"
  | "jungle"
  | "forest"
  | "highland"
  | "desert"
  | "volcanic"
  | "grassland"
  | "mountain"
  | "snow_mountain"
  | "desert_mountain"
  | "ocean"
  | "shallow_water"
  | "rocky_shore"
  | "river"
  | "wasteland";

export interface WorldCoordinate {
  x: number;
  y: number;
}

export interface WorldTile extends WorldCoordinate {
  climateZone: ClimateZone;
  terrain: TerrainType;
}

export interface NeutralVillage {
  id: string;
  position: WorldCoordinate;
  houseLegacyId: HouseLegacyId;
}

export interface AncientRuin {
  id: string;
  position: WorldCoordinate;
  imperialLegacy: ImperialLegacyDefinition;
}

export interface FactionSpawn {
  factionId: string;
  position: WorldCoordinate;
  isPlayer: boolean;
}

export interface WorldGenOptions {
  width?: number;
  height?: number;
  villageCount?: number;
  ruinCount?: number;
  aiFactionCount?: number;
  houseLegacies?: readonly HouseLegacyDefinition[];
  /** Selects a persisted terrain-generation revision for save compatibility. */
  terrainRevision?: "v2" | "v3" | "v4";
}

export interface GeneratedWorld {
  seed: string;
  width: number;
  height: number;
  tiles: WorldTile[];
  villages: NeutralVillage[];
  ruins: AncientRuin[];
  factionSpawns: FactionSpawn[];
}

const DEFAULT_OPTIONS = {
  width: 60,
  height: 60,
  villageCount: 36,
  ruinCount: 8,
  aiFactionCount: 7,
} as const;

const ZONE_TERRAINS: Record<ClimateZone, readonly TerrainType[]> = {
  north: ["snowfield", "tundra", "snow_mountain"],
  south: ["coast", "jungle", "grassland"],
  west: ["grassland", "forest", "highland", "mountain"],
  east: ["desert", "volcanic", "desert_mountain"],
};

const IMPERIAL_LEGACY_NAMES = [
  "황실 북부 수호유산",
  "황실 남부 수호유산",
  "황실 서부 수호유산",
  "황실 동부 수호유산",
] as const;

function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Small deterministic PRNG. It never reads ambient time or global randomness. */
function createRandom(seed: string): () => number {
  let state = hashSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function climateAt(x: number, y: number, width: number, height: number): ClimateZone {
  const east = x >= Math.ceil(width / 2);
  const south = y >= Math.ceil(height / 2);
  if (!east && !south) return "north";
  if (east && south) return "south";
  if (!east && south) return "west";
  return "east";
}

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)];
}

/** Draw without replacement so a generated world never repeats a special-unit source. */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

function takeHouse(pool: HouseLegacyDefinition[], preferred: readonly HouseLegacyDefinition[]): HouseLegacyDefinition | undefined {
  const index = pool.findIndex(h => preferred.some(p => p.id === h.id));
  return index >= 0 ? pool.splice(index, 1)[0] : pool.shift();
}

function terrainNoise(seed: string, x: number, y: number, scale: number): number {
  const gridX = x / scale;
  const gridY = y / scale;
  const x0 = Math.floor(gridX);
  const y0 = Math.floor(gridY);
  const tx = gridX - x0;
  const ty = gridY - y0;
  const smooth = (value: number) => value * value * (3 - 2 * value);
  const sample = (gx: number, gy: number) => createRandom(`${seed}:terrain-noise:${gx},${gy}`)();
  const top = sample(x0, y0) * (1 - smooth(tx)) + sample(x0 + 1, y0) * smooth(tx);
  const bottom = sample(x0, y0 + 1) * (1 - smooth(tx)) + sample(x0 + 1, y0 + 1) * smooth(tx);
  return top * (1 - smooth(ty)) + bottom * smooth(ty);
}

function createImperialLegacy(index: number, regionIndex: number): ImperialLegacyDefinition {
  const suffix = String(index + 1).padStart(2, "0");
  const region = CLIMATE_ZONES[regionIndex % CLIMATE_ZONES.length];
  return {
    id: `imperial_legacy_${suffix}`,
    name: IMPERIAL_LEGACY_NAMES[regionIndex % IMPERIAL_LEGACY_NAMES.length],
    regionId: region,
    specialUnitId: getImperialSpecialUnitForLegacyId(`imperial_legacy_${suffix}`)?.unitId ?? "",
    relic: {
      id: `imperial_relic_${suffix}`,
      name: `황실 ${region}의 유물 ${suffix}`,
      effects: [
        {
          type: index % 2 === 0 ? "unit_attack" : "unit_defense",
          value: 0.05,
        },
      ],
    },
  };
}

function randomFreePosition(
  width: number,
  height: number,
  random: () => number,
  occupied: Set<string>,
): WorldCoordinate {
  const capacity = width * height;
  if (occupied.size >= capacity) {
    throw new Error("World is too small for the requested number of locations.");
  }

  // Random attempts keep placement well distributed; the scan guarantees termination.
  for (let attempt = 0; attempt < capacity * 2; attempt += 1) {
    const position = {
      x: Math.floor(random() * width),
      y: Math.floor(random() * height),
    };
    const key = `${position.x},${position.y}`;
    if (!occupied.has(key)) {
      occupied.add(key);
      return position;
    }
  }

  const offset = Math.floor(random() * capacity);
  for (let step = 0; step < capacity; step += 1) {
    const cell = (offset + step) % capacity;
    const position = { x: cell % width, y: Math.floor(cell / width) };
    const key = `${position.x},${position.y}`;
    if (!occupied.has(key)) {
      occupied.add(key);
      return position;
    }
  }
  throw new Error("Unable to find an unoccupied world position.");
}

function randomFreePositionInZone(
  zone: ClimateZone,
  width: number,
  height: number,
  random: () => number,
  occupied: Set<string>,
): WorldCoordinate {
  const candidates: WorldCoordinate[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (climateAt(x, y, width, height) === zone && !occupied.has(`${x},${y}`)) {
        candidates.push({ x, y });
      }
    }
  }
  if (candidates.length === 0) {
    throw new Error(`No unoccupied tile remains in the ${zone} region.`);
  }
  const position = pick(candidates, random);
  occupied.add(`${position.x},${position.y}`);
  return position;
}

/**
 * Generates a complete world from a seed. Identical inputs produce identical
 * terrain, legacy assignments, locations, and faction spawn coordinates.
 */
export function generateWorld(seed: string, options: WorldGenOptions = {}): GeneratedWorld {
  if (!seed.trim()) throw new Error("World seed must not be empty.");

  const width = options.width ?? DEFAULT_OPTIONS.width;
  const height = options.height ?? DEFAULT_OPTIONS.height;
  const villageCount = options.villageCount ?? DEFAULT_OPTIONS.villageCount;
  const ruinCount = options.ruinCount ?? DEFAULT_OPTIONS.ruinCount;
  const aiFactionCount = options.aiFactionCount ?? DEFAULT_OPTIONS.aiFactionCount;
  const houseLegacies = options.houseLegacies ?? HOUSE_LEGACY_DEFINITIONS;

  for (const [name, value] of Object.entries({
    width,
    height,
    villageCount,
    ruinCount,
    aiFactionCount,
  })) {
    if (!Number.isSafeInteger(value) || value < (name === "width" || name === "height" ? 2 : 0)) {
      throw new Error(`Invalid world generation option: ${name}.`);
    }
  }
  if (houseLegacies.length === 0) {
    throw new Error("At least one house legacy definition is required.");
  }

  const totalLocations = villageCount + ruinCount + aiFactionCount + 1;
  if (totalLocations > width * height) {
    throw new Error("World dimensions cannot fit all villages, ruins, and faction spawns.");
  }

  const random = createRandom(seed);
  const tiles: WorldTile[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const climateZone = climateAt(x, y, width, height);
      const terrainTypes = ZONE_TERRAINS[climateZone];
      const broad = terrainNoise(seed, x, y, 9);
      const detail = terrainNoise(`${seed}:detail`, x, y, 3.5);
      const terrainSample = broad * 0.78 + detail * 0.22;
      const terrain = terrainTypes[Math.min(terrainTypes.length - 1, Math.floor(terrainSample * terrainTypes.length))];
      tiles.push({ x, y, climateZone, terrain });
    }
  }

  // The setting does not yet specify each house's canonical climate assignment.
  // Distribute the 18 houses evenly across regional pools without inventing lore.
  const regionalHousePools = new Map<ClimateZone, HouseLegacyDefinition[]>(
    CLIMATE_ZONES.map((zone) => [zone, []]),
  );
  houseLegacies.forEach((house, index) => {
    regionalHousePools.get(CLIMATE_ZONES[index % CLIMATE_ZONES.length])?.push(house);
  });
  for (const zone of CLIMATE_ZONES) {
    if (regionalHousePools.get(zone)?.length === 0) {
      regionalHousePools.set(zone, [...houseLegacies]);
    }
  }

  const occupied = new Set<string>();
  const villages: NeutralVillage[] = [];
  const availableHouses = shuffled(houseLegacies, random);
  for (let index = 0; index < villageCount; index += 1) {
    const position = randomFreePosition(width, height, random, occupied);
    const zone = climateAt(position.x, position.y, width, height);
    const house = takeHouse(availableHouses, regionalHousePools.get(zone) ?? houseLegacies);
    villages.push({
      id: `village_${String(index + 1).padStart(3, "0")}`,
      position,
      houseLegacyId: house?.id ?? "house_none",
    });
  }

  const ruins: AncientRuin[] = [];
  const imperialSlots = shuffled([0, 1, 2, 3], random);
  for (let index = 0; index < ruinCount; index += 1) {
    const regionIndex = index % CLIMATE_ZONES.length;
    const zone = CLIMATE_ZONES[regionIndex];
    const position = randomFreePositionInZone(zone, width, height, random, occupied);
    ruins.push({
      id: `ancient_ruin_${String(index + 1).padStart(3, "0")}`,
      position,
      imperialLegacy: createImperialLegacy(imperialSlots[index] ?? index, regionIndex),
    });
  }

  const factionSpawns: FactionSpawn[] = [];
  factionSpawns.push({
    factionId: "player",
    position: randomFreePosition(width, height, random, occupied),
    isPlayer: true,
  });
  for (let index = 0; index < aiFactionCount; index += 1) {
    factionSpawns.push({
      factionId: `ai_${String(index + 1).padStart(3, "0")}`,
      position: randomFreePosition(width, height, random, occupied),
      isPlayer: false,
    });
  }

  return {
    seed,
    width,
    height,
    tiles,
    villages,
    ruins,
    factionSpawns,
  };
}


/** Versioned continental generator. Kept separate so existing unversioned saves retain their original map. */
function continentalClimateAt(seed: string, x: number, y: number, width: number, height: number): ClimateZone {
  const scale = Math.max(4, Math.min(width, height) * 0.24);
  const warpedX = (x + 0.5) / width + (terrainNoise(`${seed}:climate-warp-x`, x, y, scale) - 0.5) * 0.13;
  const warpedY = (y + 0.5) / height + (terrainNoise(`${seed}:climate-warp-y`, x, y, scale) - 0.5) * 0.13;
  const centers: readonly { zone: ClimateZone; x: number; y: number }[] = [
    { zone: "north", x: 0.48, y: 0.08 },
    { zone: "south", x: 0.57, y: 0.92 },
    { zone: "west", x: 0.08, y: 0.50 },
    { zone: "east", x: 0.92, y: 0.43 },
  ];
  return centers.reduce((best, current) => {
    const bestDistance = (warpedX - best.x) ** 2 + (warpedY - best.y) ** 2;
    const currentDistance = (warpedX - current.x) ** 2 + (warpedY - current.y) ** 2;
    return currentDistance < bestDistance ? current : best;
  }).zone;
}

function continentalLandAt(seed: string, x: number, y: number, width: number, height: number): boolean {
  const scale = Math.max(4, Math.min(width, height) * 0.22);
  const nx = (x + 0.5) / width;
  const ny = (y + 0.5) / height;
  const warpedX = nx + (terrainNoise(`${seed}:coast-warp-x`, x, y, scale) - 0.5) * 0.12;
  const warpedY = ny + (terrainNoise(`${seed}:coast-warp-y`, x, y, scale) - 0.5) * 0.12;
  const landmasses = [
    { x: 0.36, y: 0.50, rx: 0.31, ry: 0.30 },
    { x: 0.82, y: 0.33, rx: 0.15, ry: 0.22 },
    { x: 0.68, y: 0.79, rx: 0.15, ry: 0.12 },
    { x: 0.12, y: 0.20, rx: 0.09, ry: 0.10 },
    { x: 0.15, y: 0.77, rx: 0.08, ry: 0.10 },
  ];
  const landShape = Math.max(...landmasses.map((mass) =>
    1 - Math.sqrt(((warpedX - mass.x) / mass.rx) ** 2 + ((warpedY - mass.y) / mass.ry) ** 2),
  ));
  // Coastlines use only broad-scale erosion and warping. Pixel-scale noise
  // produced checkerboard bays, isolated one-tile spikes, and stair-step shores.
  const coastNoise = (terrainNoise(`${seed}:coast-large`, x, y, scale * 0.72) - 0.5) * 0.20;
  return landShape + coastNoise > 0.045;
}

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function continentalTerrain(
  seed: string,
  x: number,
  y: number,
  width: number,
  height: number,
  climateZone: ClimateZone,
): TerrainType {
  const nx = (x + 0.5) / width;
  const ny = (y + 0.5) / height;
  const broad = terrainNoise(`${seed}:elevation`, x, y, Math.max(7, Math.min(width, height) * 0.24));
  const detail = terrainNoise(`${seed}:elevation-detail`, x, y, Math.max(3, Math.min(width, height) * 0.085));

  // One connected, gently curving mountain backbone rather than isolated diagonal strokes.
  const ridgePoints = [
    [0.07, 0.70], [0.22, 0.61], [0.38, 0.50],
    [0.54, 0.42], [0.70, 0.39], [0.86, 0.46], [0.96, 0.56],
  ] as const;
  let ridgeDistance = Infinity;
  for (let index = 0; index < ridgePoints.length - 1; index += 1) {
    const a = ridgePoints[index], b = ridgePoints[index + 1];
    ridgeDistance = Math.min(ridgeDistance, distanceToSegment(nx, ny, a[0], a[1], b[0], b[1]));
  }
  const ridgeStrength = Math.max(0, 1 - ridgeDistance / 0.075);
  const elevation = Math.max(broad * 0.62 + detail * 0.18, ridgeStrength * 0.96);

  // Temperature and rainfall vary continuously across the continent. ClimateZone remains
  // a regional identity for lore/spawns, not a hard biome paint boundary.
  const temperatureNoise = terrainNoise(`${seed}:temperature`, x, y, Math.max(9, Math.min(width, height) * 0.30));
  const temperature = Math.max(0, Math.min(1,
    0.86 - Math.abs(ny - 0.5) * 1.18 + (temperatureNoise - 0.5) * 0.12,
  ));
  const moistureNoise = terrainNoise(`${seed}:moisture`, x, y, Math.max(8, Math.min(width, height) * 0.22)) * 0.68
    + terrainNoise(`${seed}:moisture-detail`, x, y, Math.max(3, Math.min(width, height) * 0.09)) * 0.32;
  const eastDryness = Math.max(0, (nx - 0.48) / 0.52) * 0.30;
  const southRainfall = Math.max(0, (ny - 0.48) / 0.52) * 0.10;
  const westRainfall = Math.max(0, (0.52 - nx) / 0.52) * 0.08;
  const moisture = Math.max(0, Math.min(1, moistureNoise + southRainfall + westRainfall - eastDryness));

  if (elevation > 0.82) {
    if (temperature < 0.36) return "snow_mountain";
    if (nx > 0.68 && moisture < 0.38) return "desert_mountain";
    return "mountain";
  }
  if (elevation > 0.68) return temperature < 0.36 ? "tundra" : "highland";
  if (temperature < 0.22) return moisture > 0.48 ? "snowfield" : "tundra";
  if (temperature < 0.32) return "tundra";
  if (temperature > 0.52 && moisture < 0.13) return "wasteland";
  if (temperature > 0.48 && moisture < 0.27) return "desert";
  if (temperature > 0.60 && moisture > 0.72) return "jungle";
  if (moisture > 0.57) return "forest";
  return "grassland";
}

// Warped ridge axes break the repeated, evenly spaced mountain pattern.
function naturalRidgeTerrain(seed: string, x: number, y: number, width: number, height: number, climate: ClimateZone): TerrainType {
  const warpX = (terrainNoise(`${seed}:ridge-warp-x`, x, y, 8) - 0.5) * width * 0.12;
  const warpY = (terrainNoise(`${seed}:ridge-warp-y`, x, y, 8) - 0.5) * height * 0.12;
  const base = continentalTerrain(seed, x + warpX, y + warpY, width, height, climate);
  // Keep mountain peaks sparse: most ridge cells become traversable foothills.
  if (base === "mountain" || base === "snow_mountain" || base === "desert_mountain") {
    const peak = terrainNoise(`${seed}:peak`, x, y, 2.2);
    if (peak < 0.72) return base === "snow_mountain" ? "tundra" : base === "desert_mountain" ? "desert" : "highland";
  }
  return base;
}

/** Connect mountain headwaters to the nearest reachable coast on a four-neighbor grid. */
function carveNaturalRivers(
  seed: string, width: number, height: number, land: Set<string>, terrain: Map<string, TerrainType>,
): void {
  const key = (x: number, y: number) => `${x},${y}`;
  const dirs = [[1,0],[-1,0],[0,1],[0,-1]] as const;
  // Measure inland distance first so headwaters do not start on a coastal peak.
  const coastDistance = new Map<string, number>();
  const queue: WorldCoordinate[] = [];
  for (const k of land) {
    const [x,y] = k.split(",").map(Number);
    if (dirs.some(([dx,dy]) => !land.has(key(x+dx,y+dy)))) {
      coastDistance.set(k,0); queue.push({x,y});
    }
  }
  for (let i=0;i<queue.length;i++) {
    const p=queue[i], d=coastDistance.get(key(p.x,p.y))!;
    for (const [dx,dy] of dirs) {
      const x=p.x+dx,y=p.y+dy,k=key(x,y);
      if (land.has(k) && !coastDistance.has(k)) { coastDistance.set(k,d+1);queue.push({x,y}); }
    }
  }
  const mountains = [...land].map(k => { const [x,y] = k.split(",").map(Number); return { x,y }; })
    .filter(p => ["mountain","snow_mountain","desert_mountain"].includes(terrain.get(key(p.x,p.y))!))
    .sort((a,b) => (coastDistance.get(key(b.x,b.y)) ?? 0)-(coastDistance.get(key(a.x,a.y)) ?? 0) || a.y-b.y || a.x-b.x);
  const sources: WorldCoordinate[] = [];
  const spacing=Math.max(3,Math.min(width,height)*0.2);
  for (const p of mountains) {
    if ((coastDistance.get(key(p.x,p.y)) ?? 0)<2) continue;
    if (sources.every(q => Math.hypot(p.x-q.x,p.y-q.y)>=spacing)) sources.push(p);
    if (sources.length===3) break;
  }
  const used = new Set<string>();
  for (const source of sources) {
    const start = key(source.x, source.y);
    const dist = new Map<string, number>([[start,0]]);
    const prev = new Map<string,string>();
    const open: {x:number;y:number;cost:number}[] = [{...source,cost:0}];
    let end: string | null = null;
    while (open.length) {
      open.sort((a,b) => a.cost-b.cost || a.y-b.y || a.x-b.x);
      const p = open.shift()!;
      const k = key(p.x,p.y);
      if (p.cost !== dist.get(k)) continue;
      if (k !== start && used.has(k)) { end=k; break; }
      if (k !== start && dirs.some(([dx,dy]) => !land.has(key(p.x+dx,p.y+dy)))) { end=k; break; }
      for (const [dx,dy] of dirs) {
        const x=p.x+dx,y=p.y+dy,n=key(x,y);
        if (!land.has(n)) continue;
        const t=terrain.get(n);
        const penalty=t==="mountain"||t==="snow_mountain"||t==="desert_mountain"?5:t==="highland"?2:0;
        const bend=terrainNoise(`${seed}:river-cost`,x,y,4)*1.4;
        const cost=p.cost+1+penalty+bend;
        if (cost < (dist.get(n) ?? Infinity)) { dist.set(n,cost);prev.set(n,k);open.push({x,y,cost}); }
      }
    }
    if (!end) continue;
    let k: string | undefined=end;
    while (k && k!==start) { used.add(k);k=prev.get(k); }
  }
  for (const k of used) {
    const t=terrain.get(k);
    if (t!=="ocean" && t!=="shallow_water") terrain.set(k,"river");
  }
}

function largestConnectedLand(landPositions: readonly WorldCoordinate[], width: number, height: number): WorldCoordinate[] {
  const land = new Set(landPositions.map((position) => String(position.x) + "," + String(position.y)));
  const visited = new Set<string>();
  let largest: WorldCoordinate[] = [];
  const offsets = [{ x: 0, y: -1 }, { x: -1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }];
  for (const position of landPositions) {
    const startKey = String(position.x) + "," + String(position.y);
    if (visited.has(startKey)) continue;
    const queue = [position];
    const component: WorldCoordinate[] = [];
    visited.add(startKey);
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const current = queue[cursor];
      component.push(current);
      for (const offset of offsets) {
        const x = current.x + offset.x;
        const y = current.y + offset.y;
        const key = String(x) + "," + String(y);
        if (x < 0 || y < 0 || x >= width || y >= height || !land.has(key) || visited.has(key)) continue;
        visited.add(key);
        queue.push({ x, y });
      }
    }
    if (component.length > largest.length) largest = component;
  }
  return largest;
}

function randomFreeLandPosition(
  landPositions: readonly WorldCoordinate[],
  random: () => number,
  occupied: Set<string>,
): WorldCoordinate {
  const available = landPositions.filter((position) => !occupied.has(`${position.x},${position.y}`));
  if (available.length === 0) throw new Error("No unoccupied land tile remains for a world location.");
  const position = pick(available, random);
  occupied.add(`${position.x},${position.y}`);
  return position;
}

/** New worlds use organic coastlines, landmasses and climate-driven biomes. */
export function generateContinentalWorld(seed: string, options: WorldGenOptions = {}): GeneratedWorld {
  if (!seed.trim()) throw new Error("World seed must not be empty.");
  const width = options.width ?? DEFAULT_OPTIONS.width;
  const height = options.height ?? DEFAULT_OPTIONS.height;
  const villageCount = options.villageCount ?? DEFAULT_OPTIONS.villageCount;
  const ruinCount = options.ruinCount ?? DEFAULT_OPTIONS.ruinCount;
  const aiFactionCount = options.aiFactionCount ?? DEFAULT_OPTIONS.aiFactionCount;
  const houseLegacies = options.houseLegacies ?? HOUSE_LEGACY_DEFINITIONS;
  const terrainRevision = options.terrainRevision ?? "v4";
  for (const [name, value] of Object.entries({ width, height, villageCount, ruinCount, aiFactionCount })) {
    if (!Number.isSafeInteger(value) || value < (name === "width" || name === "height" ? 2 : 0)) {
      throw new Error(`Invalid world generation option: ${name}.`);
    }
  }
  if (houseLegacies.length === 0) throw new Error("At least one house legacy definition is required.");
  const totalLocations = villageCount + ruinCount + aiFactionCount + 1;
  if (totalLocations > width * height) throw new Error("World dimensions cannot fit all villages, ruins, and faction spawns.");

  const random = createRandom(`${seed}:continental-v2`);
  let landPositions: WorldCoordinate[] = [];
  const landMask = new Set<string>();
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (continentalLandAt(seed, x, y, width, height)) {
        landMask.add(`${x},${y}`);
        landPositions.push({ x, y });
      }
    }
  }
  // Keep all playable locations on the largest landmass until sea travel exists.
  let playableLandPositions = largestConnectedLand(landPositions, width, height);
  // Very small custom test maps remain playable even when the coast mask cannot fit all starts.
  if (playableLandPositions.length < totalLocations + 4) {
    landPositions = Array.from({ length: width * height }, (_, index) => ({ x: index % width, y: Math.floor(index / width) }));
    landMask.clear();
    landPositions.forEach((position) => landMask.add(String(position.x) + "," + String(position.y)));
    playableLandPositions = landPositions;
  }

  const terrainByPosition = new Map<string, TerrainType>();
  const climateByPosition = new Map<string, ClimateZone>();
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const key = `${x},${y}`;
      const climateZone = continentalClimateAt(seed, x, y, width, height);
      climateByPosition.set(key, climateZone);
      terrainByPosition.set(key, landMask.has(key)
        ? (terrainRevision === "v4" ? naturalRidgeTerrain(seed, x, y, width, height, climateZone) : continentalTerrain(seed, x, y, width, height, climateZone))
        : "ocean");
    }
  }

  const offsets = [{ x: 0, y: -1 }, { x: -1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const key = `${x},${y}`;
      const isLand = landMask.has(key);
      const touchesLand = offsets.some((offset) => landMask.has(`${x + offset.x},${y + offset.y}`));
      const touchesWater = offsets.some((offset) => {
        const nx = x + offset.x;
        const ny = y + offset.y;
        return nx < 0 || ny < 0 || nx >= width || ny >= height || !landMask.has(`${nx},${ny}`);
      });
      const terrain = terrainByPosition.get(key)!;
      if (!isLand && touchesLand) {
        terrainByPosition.set(key, "shallow_water");
      } else if (isLand && touchesWater) {
        if (terrainRevision === "v2") {
          if (terrain !== "mountain" && terrain !== "snow_mountain" && terrain !== "desert_mountain") {
            terrainByPosition.set(key, "coast");
          }
        } else {
          const rockyTerrain = terrain === "mountain" || terrain === "highland" || terrain === "desert_mountain";
          terrainByPosition.set(key, rockyTerrain ? "rocky_shore" : "coast");
        }
      }
    }
  }

  if (terrainRevision === "v4") {
    carveNaturalRivers(seed, width, height, landMask, terrainByPosition);
  }

  if (terrainRevision === "v3") {
    // Deterministic inland river: a narrow, gently meandering watercourse.
    // This is visual terrain only; movement rules remain unchanged.
    const riverStart = { x: width * 0.12, y: height * 0.18 };
    const riverEnd = { x: width * 0.88, y: height * 0.82 };
    const riverWidth = Math.max(0.72, Math.min(width, height) * 0.018);
    for (let x = Math.floor(riverStart.x); x <= Math.ceil(riverEnd.x); x += 1) {
      const progress = (x - riverStart.x) / (riverEnd.x - riverStart.x);
      const centerY = riverStart.y + (riverEnd.y - riverStart.y) * progress
        + Math.sin(progress * Math.PI * 2.2) * height * 0.055;
      for (let y = Math.max(0, Math.floor(centerY - riverWidth)); y <= Math.min(height - 1, Math.ceil(centerY + riverWidth)); y += 1) {
        const key = `${x},${y}`;
        if (landMask.has(key) && terrainByPosition.get(key) !== "rocky_shore") {
          terrainByPosition.set(key, "river");
        }
      }
    }
  
  }

  const riverFreePositions = playableLandPositions.filter((position) =>
    terrainByPosition.get(`${position.x},${position.y}`) !== "river");
  const spawnableLandPositions = terrainRevision !== "v2" && riverFreePositions.length >= totalLocations
    ? riverFreePositions
    : playableLandPositions;

  const tiles: WorldTile[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const key = `${x},${y}`;
      tiles.push({ x, y, climateZone: climateByPosition.get(key)!, terrain: terrainByPosition.get(key)! });
    }
  }

  const regionalHousePools = new Map<ClimateZone, HouseLegacyDefinition[]>(
    CLIMATE_ZONES.map((zone) => [zone, []]),
  );
  houseLegacies.forEach((house, index) => regionalHousePools.get(CLIMATE_ZONES[index % CLIMATE_ZONES.length])?.push(house));
  for (const zone of CLIMATE_ZONES) {
    if (regionalHousePools.get(zone)?.length === 0) regionalHousePools.set(zone, [...houseLegacies]);
  }

  const occupied = new Set<string>();
  const villages: NeutralVillage[] = [];
  const availableHouses = shuffled(houseLegacies, random);
  for (let index = 0; index < villageCount; index += 1) {
    const position = randomFreeLandPosition(spawnableLandPositions, random, occupied);
    const zone = climateByPosition.get(`${position.x},${position.y}`)!;
    const house = takeHouse(availableHouses, regionalHousePools.get(zone) ?? houseLegacies);
    villages.push({ id: `village_${String(index + 1).padStart(3, "0")}`, position, houseLegacyId: house?.id ?? "house_none" });
  }

  const ruins: AncientRuin[] = [];
  const imperialSlots = shuffled([0, 1, 2, 3], random);
  for (let index = 0; index < ruinCount; index += 1) {
    const zone = CLIMATE_ZONES[index % CLIMATE_ZONES.length];
    const candidates = spawnableLandPositions.filter((position) =>
      !occupied.has(`${position.x},${position.y}`) && climateByPosition.get(`${position.x},${position.y}`) === zone,
    );
    const position = candidates.length > 0
      ? randomFreeLandPosition(candidates, random, occupied)
      : randomFreeLandPosition(spawnableLandPositions, random, occupied);
    ruins.push({
      id: `ancient_ruin_${String(index + 1).padStart(3, "0")}`,
      position,
      imperialLegacy: createImperialLegacy(imperialSlots[index] ?? index, index % CLIMATE_ZONES.length),
    });
  }

  const factionSpawns: FactionSpawn[] = [{
    factionId: "player",
    position: randomFreeLandPosition(spawnableLandPositions, random, occupied),
    isPlayer: true,
  }];
  for (let index = 0; index < aiFactionCount; index += 1) {
    factionSpawns.push({
      factionId: `ai_${String(index + 1).padStart(3, "0")}`,
      position: randomFreeLandPosition(spawnableLandPositions, random, occupied),
      isPlayer: false,
    });
  }

  return { seed, width, height, tiles, villages, ruins, factionSpawns };
}
