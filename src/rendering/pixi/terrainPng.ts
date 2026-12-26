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

const fallback: Record<TerrainType, keyof typeof originalFiles> = {
  grassland: "grassland", forest: "forest", highland: "grassland", mountain: "wasteland",
  snowfield: "grassland", tundra: "grassland", snow_mountain: "wasteland",
  desert: "wasteland", desert_mountain: "wasteland", volcanic: "volcanic",
  jungle: "forest", coast: "grassland", ocean: "river", shallow_water: "river",
  rocky_shore: "wasteland", river: "river", wasteland: "wasteland",
};

// Terrain-only grading: keep markers and interface artwork crisp and unchanged.
function gradeTerrainPixels(pixels: Uint8ClampedArray, water: boolean) {
  const saturation = water ? 0.82 : 0.88;
  const contrast = water ? 0.88 : 0.94;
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
      // Water and shoreline cells get stronger contrast reduction than land.\n      gradeTerrainPixels(pixels, [3, 4].includes(index));\n      const canvas = document.createElement("canvas");
      canvas.width = cellW; canvas.height = cellH;
      canvas.getContext("2d")!.putImageData(cell, 0, 0);
      atlasTiles.push(softenTerrainTexture(Texture.from(canvas)));
    }
  }
  const base = {} as Record<TerrainType, Texture>;
  for (const type of Object.keys(atlasIndex) as TerrainType[]) {
    base[type] = atlasTiles.length && type !== "river" ? atlasTiles[atlasIndex[type]] : original[fallback[type]];
  }
  // The legacy river is still used when present; filter it too, without changing markers.\n  for (const texture of Object.values(original)) softenTerrainTexture(texture);\n  return { base, ground: atlasTiles[0] ?? original.grassland, detailed: atlas !== null };
}
