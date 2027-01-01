import { Application, Container, Graphics, Rectangle, Sprite, Text, Texture } from "pixi.js";
import type { TerrainType } from "../../core/worldGen";
import { getFactionDisplayName, type GameStore } from "../../core";
import type { UiStore } from "../../ui-state/uiState";
import { loadTerrainPngTextures, selectClimateTerrain } from "./terrainPng";

export interface PixiHandle {
  destroy(): void;
}

const TILE_SIZE = 32;
const STEP_X = TILE_SIZE / Math.SQRT2;
const STEP_Y = TILE_SIZE / Math.SQRT2 * 0.58;
const TILE_ART_WIDTH = 48;
const TILE_ART_HEIGHT = 40;
const MIN_ZOOM = 0.12;

const ZONE_LABELS = { north: "북부 설원·빙원", south: "남부 열대림·해안", west: "서부 초원·삼림·암산", east: "동부 사막·화산" } as const;
const TERRAIN_LABELS: Record<TerrainType, string> = {
  grassland: "초원", forest: "침엽수림", highland: "구릉", mountain: "암산",
  snowfield: "설원", tundra: "빙원", snow_mountain: "만년설 산맥",
  desert: "사막", desert_mountain: "사암 산맥", volcanic: "화산지대",
  jungle: "열대림", coast: "해안", ocean: "바다", shallow_water: "연안 해역",
  rocky_shore: "암석 해안", river: "강", wasteland: "황무지",
};
const FACTION_COLORS = [0xd85d52, 0x5b8bd9, 0xd4a84e, 0x9a72c7, 0x4ca69a, 0xc477a0, 0x8caa58];

function factionColor(factionId: string): number {
  if (factionId === "player") return 0xf4e6a2;
  let hash = 0;
  for (const char of factionId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return FACTION_COLORS[hash % FACTION_COLORS.length];
}

function tileKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function createPixiApp(host: HTMLElement, core: GameStore, ui: UiStore): PixiHandle {
  const app = new Application();
  let disposed = false;
  let initialized = false;
  let unsubscribeCore: (() => void) | null = null;
  let unsubscribeUi: (() => void) | null = null;
  let removeCanvasListeners: (() => void) | null = null;

  const init = app.init({
    resizeTo: host,
    background: "#26382f",
    antialias: true,
    autoDensity: true,
    resolution: window.devicePixelRatio || 1,
  }).then(async () => {
    initialized = true;
    if (disposed) {
      app.destroy(true, { children: true });
      return;
    }
    const markerRoot = `${import.meta.env.BASE_URL}assets/eldoria/world/`;
    const loadMarker = async (name: string): Promise<Texture | null> => {
      try {
        const image = new Image();
        image.src = `${markerRoot}world-${name}.png?v=82aa17d`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(image, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const pixels = data.data;
        const w = canvas.width, h = canvas.height;
        // Some supplied PNGs contain an opaque gray checkerboard instead of alpha.
        // Remove only edge-connected neutral pixels, preserving pale stone inside ruins.
        const isMatte = (i: number) => {
          const k = i * 4;
          const red = pixels[k], green = pixels[k + 1], blue = pixels[k + 2];
          return Math.min(red, green, blue) >= 165 &&
            Math.max(red, green, blue) - Math.min(red, green, blue) <= 14;
        };
        const seen = new Uint8Array(w * h);
        const queue: number[] = [];
        const visit = (i: number) => {
          if (i < 0 || i >= seen.length || seen[i] || !isMatte(i)) return;
          seen[i] = 1;
          queue.push(i);
        };
        for (let x = 0; x < w; x++) { visit(x); visit((h - 1) * w + x); }
        for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
        for (let head = 0; head < queue.length; head++) {
          const i = queue[head], x = i % w, y = Math.floor(i / w);
          pixels[i * 4 + 3] = 0;
          if (x > 0) visit(i - 1);
          if (x + 1 < w) visit(i + 1);
          if (y > 0) visit(i - w);
          if (y + 1 < h) visit(i + w);
        }
        ctx.putImageData(data, 0, 0);
        const texture = Texture.from(canvas);
        texture.source.style.scaleMode = "linear";
        return texture;
      } catch (error) {
        console.error(`Failed to load world marker: ${name}`, error);
        return null;
      }
    };
    const [newCastle, villageTexture, ruinTexture] = await Promise.all([loadMarker("castle"), loadMarker("village"), loadMarker("ruin")]);
    app.canvas.dataset.worldMarkers = [newCastle, villageTexture, ruinTexture].map(Boolean).join(",");
    const terrainTextures = await loadTerrainPngTextures();
    const { detailed } = terrainTextures;
    app.canvas.dataset.mapArtwork = "terrain-png";
    app.canvas.dataset.mapProjection = "isometric";
    app.canvas.dataset.mapAngleDegrees = "45";
    app.canvas.dataset.mapArtworkProjection = detailed ? "continent-atlas" : "original-png";
    host.appendChild(app.canvas);
    if (disposed) { app.destroy(true, { children: true }); return; }
    app.canvas.tabIndex = 0;
    app.canvas.setAttribute("role", "application");
    app.canvas.setAttribute("aria-label", "엘도리아 대륙 지도. 방향키로 타일 선택, 드래그로 지도 이동, 휠로 확대·축소할 수 있습니다.");
    app.canvas.setAttribute("aria-keyshortcuts", "ArrowUp ArrowDown ArrowLeft ArrowRight Home End");

    const initialState = core.getSnapshot();
    const worldWidthTiles = initialState.worldWidth;
    const worldHeightTiles = initialState.worldHeight;
    app.canvas.dataset.worldWidth = String(worldWidthTiles);
    app.canvas.dataset.worldHeight = String(worldHeightTiles);
    app.canvas.dataset.worldTileCount = String(initialState.worldTiles.length);
    const cameraLayer = new Container();
    const worldLayer = new Container();
    const tileLayer = new Container();
    const routeLayer = new Graphics();
    const territoryLayer = new Graphics();
    const terrainDetailLayer = new Graphics();
    const markerLayer = new Container();
    const interfaceLayer = new Container();
    const interfacePlate = new Graphics();
    const heading = new Text({ text: "ELDORIA · 대륙 지도", style: { fill: "#f8e9c9", fontSize: 15, fontWeight: "bold" } });
    const details = new Text({ text: "", style: { fill: "#ead8b5", fontSize: 11, stroke: { color: "#17232c", width: 3 } } });
    const legend = new Text({
      text: "색상: 타일 통제 세력 · 선: 행군 경로 · 수도/마을/유적 · 휠: 확대/축소 · 드래그: 이동",
      style: { fill: "#e7d8b8", fontSize: 10, stroke: { color: "#17232c", width: 3 } },
    });
    interfaceLayer.addChild(interfacePlate, heading, details, legend);
    cameraLayer.addChild(worldLayer);
    app.stage.addChild(cameraLayer, interfaceLayer);

    const originX = (worldHeightTiles - 1) * STEP_X + TILE_ART_WIDTH / 2;
    const originY = TILE_ART_HEIGHT * 0.6;
    const worldWidth = (worldWidthTiles + worldHeightTiles - 2) * STEP_X + TILE_ART_WIDTH;
    const worldHeight = (worldWidthTiles + worldHeightTiles - 2) * STEP_Y + TILE_ART_HEIGHT;
    const tileCenter = (x: number, y: number) => ({ x: originX + (x - y) * STEP_X, y: originY + (x + y) * STEP_Y });
    worldLayer.pivot.set(originX, originY + ((worldWidthTiles + worldHeightTiles) * STEP_Y) / 2);
    worldLayer.addChild(tileLayer, terrainDetailLayer, territoryLayer, routeLayer, markerLayer);
    const tileByPosition = new Map(initialState.worldTiles.map((tile) => [tileKey(tile.x, tile.y), tile]));
    let lastTerrainTiles: typeof initialState.worldTiles | null = null;
    let zoom = 1;
    let panX = 0;
    let panY = 0;
    let dirty = true;
    let lastCore = core.getSnapshot();
    let lastUi = ui.getSnapshot();
    let dragging = false;
    let dragMoved = false;
    let pointerStart = { x: 0, y: 0 };
    let panStart = { x: 0, y: 0 };

    const positionWorld = () => {
      cameraLayer.position.set(app.screen.width / 2 + panX, app.screen.height / 2 + panY);
      cameraLayer.scale.set(zoom, zoom);
    };

    const fitWorld = () => {
      const scale = Math.min((app.screen.width - 48) / worldWidth, (app.screen.height - 88) / worldHeight);
      zoom = Math.max(MIN_ZOOM, Math.min(1.35, scale));
      panX = 0;
      panY = 0;
      positionWorld();
    };

    const addMarker = (x: number, y: number, color: number, symbol: string, label: string) => {
      const marker = new Graphics();
      const { x: centerX, y: centerY } = tileCenter(x, y);
      const texture = symbol === "capital" ? newCastle : symbol === "village" ? villageTexture : ruinTexture;
      if (texture) {
        const sprite = new Sprite(texture);
        sprite.anchor.set(0.5, 0.72);
        sprite.position.set(centerX, centerY);
        // Fit marker artwork inside one projected tile; never let source aspect ratio expand its footprint.
        const maxWidth = 2 * STEP_X * (symbol === "capital" ? 0.78 : 0.58);
        const maxHeight = 2 * STEP_Y * 1.05;
        const scale = Math.min(maxWidth / texture.width, maxHeight / texture.height);
        sprite.width = texture.width * scale;
        sprite.height = texture.height * scale;
        markerLayer.addChild(sprite);
      }
      if (symbol === "capital") {
        // Faction color remains independent of the shared castle artwork.
        marker.moveTo(centerX + 8, centerY - 17).lineTo(centerX + 15, centerY - 6)
          .stroke({ color: 0x30281f, width: 1.2 });
        marker.moveTo(centerX + 15, centerY - 25).lineTo(centerX + 15, centerY - 14)
          .lineTo(centerX + 15, centerY - 11).closePath()
          .fill({ color }).stroke({ color: 0x30281f, width: 0.8 });
      }
      markerLayer.addChild(marker);
      const markerLabel = label || (symbol === "village" ? "중립 마을" : symbol === "ruin" ? "유적" : "수도");
      if (markerLabel) {
        const text = new Text({ text: markerLabel, style: { fill: "#fff4d8", fontSize: 9, stroke: { color: "#26312d", width: 2 } } });
        text.anchor.set(0.5, 0);
        text.position.set(centerX, centerY + 15);
        markerLayer.addChild(text);
      }
    };

    const draw = () => {
      const state = core.getSnapshot();
      const selection = ui.getSnapshot().selectedId;
      routeLayer.clear();
      territoryLayer.clear();
      markerLayer.removeChildren().forEach((child) => child.destroy());

      const tileStateByPosition = new Map(state.worldTiles.map((tile) => [tileKey(tile.x, tile.y), tile]));
      if (state.worldTiles !== lastTerrainTiles) {
        terrainDetailLayer.clear();
        tileLayer.removeChildren().forEach((child) => child.destroy());
        const orderedTiles = [...state.worldTiles].sort((a, b) => (a.x + a.y) - (b.x + b.y) || a.x - b.x);
        for (const tile of orderedTiles) {
          const center = tileCenter(tile.x, tile.y);
          const addTerrainSprite = (texture: Texture, atlasTile: boolean) => {
            const sprite = new Sprite(texture);
            sprite.anchor.set(0.5);
            sprite.position.set(center.x, center.y);
            // Scale the actual diamond footprint, not the square source canvas.
            sprite.width = 2 * STEP_X * (atlasTile ? 256 / 240 : 128 / 108);
            sprite.height = 2 * STEP_Y * (atlasTile ? 204 / 160 : 128 / 78);
            tileLayer.addChild(sprite);
          };
          // Rivers are drawn as narrow overlays, not full water diamonds.
          const riverGround: TerrainType = tile.climateZone === "north" ? "tundra" : tile.climateZone === "east" ? "desert" : "grassland";
          const artwork = selectClimateTerrain(terrainTextures, tile.terrain === "river" && terrainTextures.riverSegment ? { ...tile, terrain: riverGround } : tile);
          addTerrainSprite(artwork.texture, artwork.atlasTile);
        }
        // Draw transparent raster overlays along actual neighbor connections.
        // Unlike repeated water diamonds, these segments meet at tile centers.
        const mountains = new Set<TerrainType>(["mountain", "snow_mountain", "desert_mountain"]);
        const addSegment = (texture: Texture, ax: number, ay: number, bx: number, by: number, thickness: number, alpha: number) => {
          const sprite = new Sprite(texture);
          sprite.anchor.set(0.5);
          sprite.position.set((ax + bx) / 2, (ay + by) / 2);
          sprite.rotation = Math.atan2(by - ay, bx - ax);
          sprite.width = Math.hypot(bx - ax, by - ay) * 1.12;
          sprite.height = thickness;
          sprite.alpha = alpha;
          tileLayer.addChild(sprite);
        };
        for (const tile of orderedTiles) {
          const center = tileCenter(tile.x, tile.y);
          const neighbors = [{ dx: 1, dy: 0 }, { dx: 0, dy: 1 }];
          for (const { dx, dy } of neighbors) {
            const neighbor = tileStateByPosition.get(tileKey(tile.x + dx, tile.y + dy));
            if (!neighbor) continue;
            const next = tileCenter(neighbor.x, neighbor.y);
            const riverPair = tile.terrain === "river" && neighbor.terrain === "river";
            const riverMouth = (tile.terrain === "river" && ["coast", "rocky_shore", "shallow_water", "ocean"].includes(neighbor.terrain))
              || (neighbor.terrain === "river" && ["coast", "rocky_shore", "shallow_water", "ocean"].includes(tile.terrain));
            if (riverPair || riverMouth) {
              // Draw only connected river-channel edges. Connecting every river
              // tile to adjacent land created the visible blue lattice.
              const dx = next.x - center.x, dy = next.y - center.y;
              const length = Math.hypot(dx, dy) || 1;
              const bend = Math.sin(tile.x * 12.9898 + tile.y * 78.233 + neighbor.x * 37.719 + neighbor.y * 19.19) * length * 0.12;
              const cx = (center.x + next.x) / 2 - dy / length * bend;
              const cy = (center.y + next.y) / 2 + dx / length * bend;
              const river = new Graphics();
              river.moveTo(center.x, center.y).quadraticCurveTo(cx, cy, next.x, next.y)
                .stroke({ color: 0x315f70, width: STEP_Y * 0.34, alpha: 0.92 });
              river.moveTo(center.x, center.y).quadraticCurveTo(cx, cy, next.x, next.y)
                .stroke({ color: 0x8bbfc0, width: STEP_Y * 0.18, alpha: 0.96 });
              tileLayer.addChild(river);
            } else if (terrainTextures.ridgeOverlay && mountains.has(tile.terrain) && mountains.has(neighbor.terrain)) {
              const ridgeVariation = 0.8 + (Math.sin(tile.x * 17.13 + tile.y * 43.71) + 1) * 0.25;
              addSegment(terrainTextures.ridgeOverlay, center.x, center.y, next.x, next.y, STEP_Y * 0.65 * ridgeVariation, 0.18 + (ridgeVariation - 0.8) * 0.12);
            }
          }
        }
        lastTerrainTiles = state.worldTiles;
      }

      const drawDiamond = (graphics: Graphics, cx: number, cy: number, color: number, alpha: number, width: number) => {
        graphics.moveTo(cx, cy - STEP_Y).lineTo(cx + STEP_X, cy).lineTo(cx, cy + STEP_Y).lineTo(cx - STEP_X, cy).closePath();
        if (alpha > 0) graphics.fill({ color, alpha });
        graphics.stroke({ color, alpha: 0.92, width });
      };
      for (const tile of state.worldTiles) {
        const center = tileCenter(tile.x, tile.y);
        const owner = tile.ownerFactionId;
        if (!owner) {
          territoryLayer.moveTo(center.x, center.y - STEP_Y).lineTo(center.x + STEP_X, center.y).lineTo(center.x, center.y + STEP_Y).lineTo(center.x - STEP_X, center.y).closePath().stroke({ color: 0x26382f, alpha: 0.18, width: 0.45 });
          continue;
        }
        const color = factionColor(owner);
        drawDiamond(territoryLayer, center.x, center.y, color, 0.035, 0.45);
        const edges = [
          { dx: 1, dy: 0, ax: center.x + STEP_X, ay: center.y, bx: center.x, by: center.y + STEP_Y },
          { dx: 0, dy: 1, ax: center.x, ay: center.y + STEP_Y, bx: center.x - STEP_X, by: center.y },
          { dx: -1, dy: 0, ax: center.x - STEP_X, ay: center.y, bx: center.x, by: center.y - STEP_Y },
          { dx: 0, dy: -1, ax: center.x, ay: center.y - STEP_Y, bx: center.x + STEP_X, by: center.y },
        ];
        for (const edge of edges) {
          const neighbor = tileStateByPosition.get(tileKey(tile.x + edge.dx, tile.y + edge.dy));
          if (neighbor?.ownerFactionId !== owner) {
            territoryLayer.moveTo(edge.ax, edge.ay).lineTo(edge.bx, edge.by).stroke({ color, alpha: 0.72, width: 1.15 });
          }
        }
      }

      for (const march of state.marches) {
        const color = factionColor(march.factionId);
        const pathKeys = march.pathTileKeys ?? [];
        if (pathKeys.length > 1) {
          const points = pathKeys.map((key) => key.split(",").map(Number));
          const first = tileCenter(points[0][0], points[0][1]);
          routeLayer.moveTo(first.x, first.y);
          for (const point of points.slice(1)) { const next = tileCenter(point[0], point[1]); routeLayer.lineTo(next.x, next.y); }
        } else {
          const origin = tileCenter(march.origin.x, march.origin.y);
          const destination = tileCenter(march.destination.x, march.destination.y);
          routeLayer.moveTo(origin.x, origin.y).lineTo(destination.x, destination.y);
        }
        routeLayer.stroke({ color, width: 2.5, alpha: 0.95 });
        const destination = tileCenter(march.destination.x, march.destination.y);
        routeLayer.circle(destination.x, destination.y, 4.5).fill({ color }).stroke({ color: 0xfff0c8, width: 1.4 });
      }

      const top = tileCenter(0, 0), right = tileCenter(worldWidthTiles - 1, 0);
      const bottom = tileCenter(worldWidthTiles - 1, worldHeightTiles - 1), left = tileCenter(0, worldHeightTiles - 1);
      territoryLayer.moveTo(top.x, top.y - STEP_Y).lineTo(right.x + STEP_X, right.y)
        .lineTo(bottom.x, bottom.y + STEP_Y).lineTo(left.x - STEP_X, left.y).closePath()
        .stroke({ color: 0xd4c49e, alpha: 0.38, width: 1.15 });

      for (const territory of state.territories) {
        const faction = state.factions.find((item) => item.id === territory.ownerFactionId);
        if (territory.kind === "capital") addMarker(territory.position.x, territory.position.y, factionColor(territory.ownerFactionId ?? "player"), "capital", faction ? getFactionDisplayName(faction.id, faction.name) : "");
        else if (territory.kind === "village") addMarker(territory.position.x, territory.position.y, 0xe8d5a5, "village", "");
        else if (territory.kind === "ruin") addMarker(territory.position.x, territory.position.y, 0x9f83c5, "ruin", "");
      }

      if (selection?.startsWith("tile:")) {
        const [x, y] = selection.slice(5).split(",").map(Number);
        if (Number.isInteger(x) && Number.isInteger(y) && tileByPosition.has(tileKey(x, y))) {
          const center = tileCenter(x, y);
          drawDiamond(territoryLayer, center.x, center.y, 0xffe7a6, 0.07, 2.0);
          const tile = tileStateByPosition.get(tileKey(x, y)) ?? tileByPosition.get(tileKey(x, y))!;
          const territory = state.territories.find((item) => item.position.x === x && item.position.y === y);
          const zoneName = ZONE_LABELS[tile.climateZone];
          details.text = `선택 좌표 (${x}, ${y}) · ${zoneName} · ${TERRAIN_LABELS[tile.terrain]} · 통제 ${state.factions.find(f => f.id === tile.ownerFactionId) ? getFactionDisplayName(tile.ownerFactionId!, state.factions.find(f => f.id === tile.ownerFactionId)!.name) : "중립"}${territory ? ` · ${territory.id}` : " · 거점 없음"}`;
        } else {
          details.text = "타일을 선택하세요.";
        }
      } else {
        details.text = `게임 시간 ${Math.floor(state.elapsedSeconds)}초 · 통제 타일 ${state.worldTiles.filter((tile) => tile.ownerFactionId).length}개 · 거점 ${state.territories.filter((item) => item.ownerFactionId).length}개 · 행군 ${state.marches.length}개`;
      }

      interfacePlate.clear();
      interfacePlate.roundRect(12, 10, 460, 62, 8).fill({ color: 0x1d2b23, alpha: 0.88 }).stroke({ color: 0xd5bd88, alpha: 0.7, width: 1 });
      interfacePlate.roundRect(12, app.screen.height - 36, 540, 26, 7).fill({ color: 0x1d2b23, alpha: 0.84 }).stroke({ color: 0xd5bd88, alpha: 0.48, width: 1 });
      heading.position.set(22, 18);
      details.position.set(22, 43);
      legend.position.set(18, app.screen.height - 24);
      lastCore = state;
      lastUi = ui.getSnapshot();
    };

    const screenToTile = (screenX: number, screenY: number) => {
      const local = worldLayer.toLocal({ x: screenX, y: screenY });
      const projectedX = (local.x - originX) / STEP_X;
      const projectedY = (local.y - originY) / STEP_Y;
      return { x: Math.floor((projectedX + projectedY) / 2 + 0.5), y: Math.floor((projectedY - projectedX) / 2 + 0.5) };
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const selectedId = ui.getSnapshot().selectedId;
      const match = selectedId?.startsWith("tile:")
        ? /^(\d+),(\d+)$/.exec(selectedId.slice(5))
        : null;
      let x = match ? Number(match[1]) : Math.floor(worldWidthTiles / 2);
      let y = match ? Number(match[2]) : Math.floor(worldHeightTiles / 2);
      switch (event.key) {
        case "ArrowUp": y -= 1; break;
        case "ArrowDown": y += 1; break;
        case "ArrowLeft": x -= 1; break;
        case "ArrowRight": x += 1; break;
        case "Home": x = 0; y = 0; break;
        case "End": x = worldWidthTiles - 1; y = worldHeightTiles - 1; break;
        default: return;
      }
      event.preventDefault();
      x = Math.max(0, Math.min(worldWidthTiles - 1, x));
      y = Math.max(0, Math.min(worldHeightTiles - 1, y));
      ui.set({ ...ui.getSnapshot(), selectedId: `tile:${x},${y}` });
      app.canvas.setAttribute("aria-label", `엘도리아 대륙 지도. 선택 좌표 ${x}, ${y}. 방향키로 이동, Home과 End로 모서리 이동.`);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      dragging = true;
      dragMoved = false;
      pointerStart = { x: event.clientX, y: event.clientY };
      panStart = { x: panX, y: panY };
      app.canvas.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) return;
      const dx = event.clientX - pointerStart.x;
      const dy = event.clientY - pointerStart.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) dragMoved = true;
      if (dragMoved) {
        panX = panStart.x + dx;
        panY = panStart.y + dy;
        positionWorld();
      }
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (!dragMoved) {
        const bounds = app.canvas.getBoundingClientRect();
        const tile = screenToTile(event.clientX - bounds.left, event.clientY - bounds.top);
        if (tile.x >= 0 && tile.y >= 0 && tile.x < worldWidthTiles && tile.y < worldHeightTiles) {
          ui.set({ ...ui.getSnapshot(), selectedId: `tile:${tile.x},${tile.y}` });
        }
      }
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const bounds = app.canvas.getBoundingClientRect();
      const pointerX = event.clientX - bounds.left;
      const pointerY = event.clientY - bounds.top;
      const anchor = worldLayer.toLocal({ x: pointerX, y: pointerY });
      zoom = Math.max(MIN_ZOOM, Math.min(2.8, zoom * (event.deltaY < 0 ? 1.12 : 0.89)));
      positionWorld();
      const projectedAnchor = worldLayer.toGlobal(anchor);
      panX += pointerX - projectedAnchor.x;
      panY += pointerY - projectedAnchor.y;
      positionWorld();
    };

    app.canvas.addEventListener("keydown", onKeyDown);
    app.canvas.addEventListener("pointerdown", onPointerDown);
    app.canvas.addEventListener("pointermove", onPointerMove);
    app.canvas.addEventListener("pointerup", onPointerUp);
    app.canvas.addEventListener("pointercancel", onPointerUp);
    app.canvas.addEventListener("wheel", onWheel, { passive: false });
    removeCanvasListeners = () => {
      app.canvas.removeEventListener("keydown", onKeyDown);
      app.canvas.removeEventListener("pointerdown", onPointerDown);
      app.canvas.removeEventListener("pointermove", onPointerMove);
      app.canvas.removeEventListener("pointerup", onPointerUp);
      app.canvas.removeEventListener("pointercancel", onPointerUp);
      app.canvas.removeEventListener("wheel", onWheel);
    };

    app.stage.eventMode = "static";
    app.stage.hitArea = new Rectangle(0, 0, app.screen.width, app.screen.height);
    fitWorld();

    let firstDraw = true;
    unsubscribeCore = core.subscribe(() => { dirty = true; });
    unsubscribeUi = ui.subscribe(() => { dirty = true; });
    app.ticker.add(() => {
      const nextCore = core.getSnapshot();
      const nextUi = ui.getSnapshot();
      if (dirty || firstDraw || nextCore !== lastCore || nextUi !== lastUi) {
        dirty = false;
        firstDraw = false;
        draw();
      }
    });
    app.renderer.on("resize", () => {
      app.stage.hitArea = new Rectangle(0, 0, app.screen.width, app.screen.height);
      fitWorld();
      dirty = true;
    });
  });

  void init;

  return {
    destroy() {
      disposed = true;
      unsubscribeCore?.();
      unsubscribeUi?.();
      removeCanvasListeners?.();
      unsubscribeCore = null;
      unsubscribeUi = null;
      removeCanvasListeners = null;
      if (initialized) app.destroy(true, { children: true });
    },
  };
}
