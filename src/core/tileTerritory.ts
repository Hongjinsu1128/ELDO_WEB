import { inheritMarchTerrainCaches } from "./pathfinding";
import type { GameState } from "./storage";

export interface TileCoordinate { x: number; y: number; }

/** Settlement capture controls exactly its tile; no surrounding expansion is inferred. */
export function setTerritoryOwner(state: GameState, territoryId: string, ownerFactionId: string | null): GameState {
  const territory = state.territories.find((item) => item.id === territoryId);
  if (!territory) throw new Error(`Unknown territory: ${territoryId}.`);
  if (ownerFactionId !== null && !state.factions.some((faction) => faction.id === ownerFactionId)) {
    throw new Error(`Unknown tile owner faction: ${ownerFactionId}.`);
  }
  const tileIndex = state.worldTiles.findIndex((tile) => tile.x === territory.position.x && tile.y === territory.position.y);
  if (tileIndex < 0) throw new Error(`Territory ${territoryId} is outside the stored tile map.`);
  if (territory.ownerFactionId === ownerFactionId && state.worldTiles[tileIndex].ownerFactionId === ownerFactionId) return state;
  const next = {
    ...state,
    territories: state.territories.map((item) => item.id === territoryId ? { ...item, ownerFactionId } : item),
    worldTiles: state.worldTiles.map((tile, index) => index === tileIndex ? { ...tile, ownerFactionId } : tile),
  };
  inheritMarchTerrainCaches(state, next);
  return next;
}

/** Deterministic cardinally connected components of one faction's controlled tiles. */
export function getTileControlComponents(state: GameState, factionId: string): TileCoordinate[][] {
  const owned = state.worldTiles.filter((tile) => tile.ownerFactionId === factionId).sort((a,b) => a.y-b.y || a.x-b.x);
  const byPosition = new Map(owned.map((tile) => [`${tile.x},${tile.y}`, tile]));
  const visited = new Set<string>();
  const components: TileCoordinate[][] = [];
  const offsets = [{x:0,y:-1},{x:-1,y:0},{x:1,y:0},{x:0,y:1}];
  for (const tile of owned) {
    const key = `${tile.x},${tile.y}`;
    if (visited.has(key)) continue;
    const queue = [tile]; const component: TileCoordinate[] = []; visited.add(key);
    for (let cursor=0; cursor<queue.length; cursor+=1) {
      const current=queue[cursor]; component.push({x:current.x,y:current.y});
      for (const offset of offsets) {
        const nextKey=`${current.x+offset.x},${current.y+offset.y}`;
        const next=byPosition.get(nextKey);
        if (!next || visited.has(nextKey)) continue;
        visited.add(nextKey); queue.push(next);
      }
    }
    component.sort((a,b)=>a.y-b.y || a.x-b.x); components.push(component);
  }
  return components.sort((a,b)=>a[0].y-b[0].y || a[0].x-b[0].x);
}
