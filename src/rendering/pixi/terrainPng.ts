import { Assets, Rectangle, Texture } from "pixi.js";
import type { TerrainType } from "../../core/worldGen";

const originalFiles = {
  grassland: "grassland",
  forest: "forest",
  volcanic: "volcano",
  river: "river",
  wasteland: "wasteland",
} as const;

const atlasIndex: Record<TerrainType, number> = {
  grassland: 0, forest: 6, highland: 8, mountain: 9,
  snowfield: 2, tundra: 16, snow_mountain: 10,
  desert: 5, desert_mountain: 11, volcanic: 14,
  jungle: 12, coast: 4, ocean: 3, shallow_water: 4,
  rocky_shore: 13, river: 0, wasteland: 15,
};

const fallback: Record<TerrainType, keyof typeof originalFiles> = {
  grassland: "grassland", forest: "forest", highland: "grassland", mountain: "wasteland",
  snowfield: "grassland", tundra: "grassland", snow_mountain: "wasteland",
  desert: "wasteland", desert_mountain: "wasteland", volcanic: "volcanic",
  jungle: "forest", coast: "grassland", ocean: "river", shallow_water: "river",
  rocky_shore: "wasteland", river: "river", wasteland: "wasteland",
};

export async function loadTerrainPngTextures(): Promise<{
  base: Record<TerrainType, Texture>;
  ground: Texture;
  detailed: boolean;
}> {
  const root = `${import.meta.env.BASE_URL}assets/eldoria/terrain/`;
  const original = {} as Record<keyof typeof originalFiles, Texture>;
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
  const base = {} as Record<TerrainType, Texture>;
  for (const type of Object.keys(atlasIndex) as TerrainType[]) {
    if (type in original) {
      base[type] = original[type as keyof typeof originalFiles];
    } else if (atlas) {
      const index = atlasIndex[type];
      base[type] = new Texture({ source: atlas.source, frame: new Rectangle((index % 6) * 256, Math.floor(index / 6) * 256, 256, 256) });
    } else {
      base[type] = original[fallback[type]];
    }
  }
  return { base, ground: original.grassland, detailed: atlas !== null };
}
