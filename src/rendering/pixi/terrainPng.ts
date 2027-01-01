import { Assets, Texture } from "pixi.js";
import type { TerrainType } from "../../core/worldGen";

const originalFiles = {
  grassland: "grassland",
  forest: "forest",
  volcanic: "volcano",
  river: "river",
  wasteland: "wasteland",
} as const;

const atlasIndex: Record<TerrainType, number> = {
  grassland: 0, forest: 7, highland: 8, mountain: 9,
  snowfield: 2, tundra: 16, snow_mountain: 10,
  desert: 5, desert_mountain: 11, volcanic: 14,
  jungle: 12, coast: 4, ocean: 3, shallow_water: 4,
  rocky_shore: 13, river: 0, wasteland: 15,
};

// Climate-specific raster artwork supplied in the 24-tile terrain pack.
const climateTiles = {
  north: { grassland: "snow_plains", highland: "tundra", mountain: "snow_mountain", forest: "snow_forest", coast: "snow_coast", rocky_shore: "snow_rocky_coast" },
  west: { grassland: "temperate_plains", highland: "temperate_highland", mountain: "temperate_mountain", forest: "temperate_forest", coast: "temperate_coast", rocky_shore: "temperate_rocky_coast" },
  east: { grassland: "desert_plains", highland: "desert_highland", mountain: "desert_mountain", forest: "desert_oasis", coast: "desert_coast", rocky_shore: "desert_rocky_coast" },
  south: { grassland: "tropical_plains", highland: "tropical_highland", mountain: "tropical_mountain", forest: "jungle", coast: "tropical_coast", rocky_shore: "volcanic_rocky_coast" },
} as const;

type ClimateArtwork = Record<string, Texture>;

const fallback: Record<TerrainType, keyof typeof originalFiles> = {
  grassland: "grassland", forest: "forest", highland: "grassland", mountain: "wasteland",
  snowfield: "grassland", tundra: "grassland", snow_mountain: "wasteland",
  desert: "wasteland", desert_mountain: "wasteland", volcanic: "volcanic",
  jungle: "forest", coast: "grassland", ocean: "river", shallow_water: "river",
  rocky_shore: "wasteland", river: "river", wasteland: "wasteland",
};

// Terrain-only grading: keep markers and interface artwork crisp and unchanged.
function gradeTerrainPixels(pixels: Uint8ClampedArray, water: boolean) {
  const saturation = water ? 0.88 : 0.92;
  const contrast = water ? 0.92 : 0.96;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] === 0) continue;
    const red = pixels[i], green = pixels[i + 1], blue = pixels[i + 2];
    const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    for (let channel = 0; channel < 3; channel++) {
      const muted = luminance + (pixels[i + channel] - luminance) * saturation;
      pixels[i + channel] = Math.max(0, Math.min(255, 128 + (muted - 128) * contrast));
    }
  }
}

function softenTerrainTexture(texture: Texture) {
  texture.source.style.scaleMode = "linear";
  texture.source.autoGenerateMipmaps = true;
  texture.source.updateMipmaps();
  return texture;
}

export async function loadTerrainPngTextures(): Promise<{
  base: Record<TerrainType, Texture>;
  ground: Texture;
  climate: ClimateArtwork;
  riverSegment: Texture | null;
  ridgeOverlay: Texture | null;
  detailed: boolean;
}> {
  const root = `${import.meta.env.BASE_URL}assets/eldoria/terrain/`;
  const original = {} as Record<keyof typeof originalFiles, Texture>;
  const climate: ClimateArtwork = {};
  const naturalRoot = `${root}natural/`;
  const [riverSegment, ridgeOverlay] = await Promise.all([
    Assets.load<Texture>(`${naturalRoot}river-segment.png`).catch(() => null),
    Assets.load<Texture>(`${naturalRoot}mountain-ridge-overlay.png`).catch(() => null),
  ]);
  const climateRoot = `${root}eldoria_terrain_png_24/`;
  await Promise.all([...new Set(Object.values(climateTiles).flatMap((tiles) => Object.values(tiles)))].map(async (name) => {
    try {
      climate[name] = softenTerrainTexture(await Assets.load<Texture>(`${climateRoot}terrain-${name}.png`));
    } catch {
      // Missing optional climate artwork falls back to the original terrain texture.
    }
  }));
  await Promise.all(Object.entries(originalFiles).map(async ([type, file]) => {
    original[type as keyof typeof originalFiles] = await Assets.load<Texture>(`${root}terrain-${file}.png`);
  }));
  let atlas: Texture | null = null;
  try {
    atlas = await Assets.load<Texture>(`${root}terrain-continent-atlas.png`);
    if (atlas.width !== 1536 || atlas.height !== 1024) atlas = null;
  } catch {
    // The original five PNGs remain usable until the new atlas is installed.
  }
  // The supplied artwork is six columns by FIVE rows. Each cell contains
  // a dark-green matte, not transparency; remove only edge-connected matte.
  const atlasTiles: Texture[] = [];
  if (atlas) {
    const image = new Image();
    image.src = `${root}terrain-continent-atlas.png`;
    await image.decode();
    const sheet = document.createElement("canvas");
    sheet.width = image.naturalWidth; sheet.height = image.naturalHeight;
    const sheetCtx = sheet.getContext("2d", { willReadFrequently: true })!;
    sheetCtx.drawImage(image, 0, 0);
    const cellW = 256, cellH = 204;
    for (let index = 0; index < 30; index++) {
      const x = (index % 6) * cellW, y = Math.round(Math.floor(index / 6) * 204.8);
      const cell = sheetCtx.getImageData(x, y, cellW, cellH);
      const pixels = cell.data;
      const seen = new Uint8Array(cellW * cellH);
      const queue: number[] = [];
      const matte = (i: number) => {
        const k = i * 4, red = pixels[k], green = pixels[k + 1], blue = pixels[k + 2];
        return green > red && green > blue && red < 65 && green < 85 && blue < 70 && green - red > 6;
      };
      const visit = (i: number) => {
        if (i < 0 || i >= seen.length || seen[i] || !matte(i)) return;
        seen[i] = 1; queue.push(i);
      };
      for (let xx = 0; xx < cellW; xx++) { visit(xx); visit((cellH - 1) * cellW + xx); }
      for (let yy = 0; yy < cellH; yy++) { visit(yy * cellW); visit(yy * cellW + cellW - 1); }
      for (let head = 0; head < queue.length; head++) {
        const i = queue[head], xx = i % cellW, yy = Math.floor(i / cellW);
        pixels[i * 4 + 3] = 0;
        if (xx > 0) visit(i - 1); if (xx + 1 < cellW) visit(i + 1);
        if (yy > 0) visit(i - cellW); if (yy + 1 < cellH) visit(i + cellW);
      }
      // Water and shoreline cells get stronger contrast reduction than land.
      gradeTerrainPixels(pixels, [3, 4].includes(index));
      const canvas = document.createElement("canvas");
      canvas.width = cellW; canvas.height = cellH;
      canvas.getContext("2d")!.putImageData(cell, 0, 0);
      atlasTiles.push(softenTerrainTexture(Texture.from(canvas)));
    }
  }
  const base = {} as Record<TerrainType, Texture>;
  for (const type of Object.keys(atlasIndex) as TerrainType[]) {
    base[type] = atlasTiles.length && type !== "river" ? atlasTiles[atlasIndex[type]] : original[fallback[type]];
  }
  // The legacy river is still used when present; filter it too, without changing markers.
  for (const texture of Object.values(original)) softenTerrainTexture(texture);
  return { base, climate, riverSegment, ridgeOverlay, ground: atlasTiles[0] ?? original.grassland, detailed: atlas !== null };
}

/** Select artwork without changing the simulation's terrain or save data. */
export function selectClimateTerrain(
  textures: { base: Record<TerrainType, Texture>; ground: Texture; climate: ClimateArtwork; detailed: boolean },
  tile: { terrain: TerrainType; climateZone: keyof typeof climateTiles; x: number; y: number },
): { texture: Texture; atlasTile: boolean } {
  const terrain = tile.terrain;
  const zone = climateTiles[tile.climateZone];

  // Do not let broad lore regions repaint every ordinary tile with a different
  // palette. That created hard visual borders across otherwise continuous plains.
  // Climate artwork is reserved for genuinely climate-specific terrain; common
  // landforms use the same raster family so plains, forests and foothills can flow.
  const climateKey =
    terrain === "snowfield" || terrain === "tundra" ? "grassland"
    : terrain === "snow_mountain" ? "mountain"
    : terrain === "desert" || terrain === "wasteland" ? "grassland"
    : terrain === "desert_mountain" ? "mountain"
    : terrain === "jungle" ? "forest"
    : null;

  if (climateKey && textures.climate[zone[climateKey]]) {
    const climateAppropriate =
      (tile.climateZone === "north" && (terrain === "snowfield" || terrain === "tundra" || terrain === "snow_mountain")) ||
      (tile.climateZone === "east" && (terrain === "desert" || terrain === "desert_mountain" || terrain === "wasteland")) ||
      (tile.climateZone === "south" && terrain === "jungle");
    if (climateAppropriate) return { texture: textures.climate[zone[climateKey]], atlasTile: false };
  }

  return {
    texture: terrain === "grassland" || terrain === "river" ? textures.ground : textures.base[terrain],
    atlasTile: textures.detailed,
  };
}
