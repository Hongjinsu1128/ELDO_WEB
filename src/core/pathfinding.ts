import type { GameState } from "./storage";
import type { TerrainType } from "./worldGen";
export type TerrainMovementCosts = Partial<Record<TerrainType, number>>;
type Entry = { key: string; x: number; y: number; cost: number; steps: number };
const keyOf = (p: { x: number; y: number }) => String(p.x) + "," + String(p.y);
function compare(a: Entry, b: Entry): number { return a.cost-b.cost || a.steps-b.steps || a.y-b.y || a.x-b.x; }
class MinQueue {
  private values: Entry[] = [];
  get size(): number { return this.values.length; }
  push(value: Entry): void {
    this.values.push(value); let i=this.values.length-1;
    while(i>0){const p=Math.floor((i-1)/2);if(compare(this.values[p],value)<=0)break;this.values[i]=this.values[p];i=p;}
    this.values[i]=value;
  }
  pop(): Entry | undefined {
    if(!this.values.length)return undefined;
    const first=this.values[0],last=this.values.pop()!;
    if(this.values.length){let i=0;while(true){const l=i*2+1,r=l+1;if(l>=this.values.length)break;let c=l;if(r<this.values.length&&compare(this.values[r],this.values[l])<0)c=r;if(compare(last,this.values[c])<=0)break;this.values[i]=this.values[c];i=c;}this.values[i]=last;}
    return first;
  }
}
const marchPathCache = new WeakMap<object, Map<string, readonly string[] | null>>();
const MAX_CACHED_PATHS_PER_WORLD = 256;
const marchTileIndexCache = new WeakMap<object, ReadonlyMap<string, GameState["worldTiles"][number]>>();
function getMarchTileIndex(state: GameState): ReadonlyMap<string, GameState["worldTiles"][number]> {
  let index = marchTileIndexCache.get(state.worldTiles);
  if (!index) {
    index = new Map(state.worldTiles.map(tile => [keyOf(tile), tile]));
    marchTileIndexCache.set(state.worldTiles, index);
  }
  return index;
}
/** Deterministic four-direction Dijkstra. Unspecified terrain costs default to 1. */
export function findMarchPath(state: GameState, origin: {x:number;y:number}, destination: {x:number;y:number}, terrainCosts: TerrainMovementCosts = {}): string[] | null {
  for(const [terrain,cost] of Object.entries(terrainCosts)){if(!Number.isFinite(cost)||cost<=0)throw new Error("Invalid movement cost for "+terrain+".");}
  const tiles=getMarchTileIndex(state);
  const cacheKey = JSON.stringify([origin.x,origin.y,destination.x,destination.y,
    Object.entries(terrainCosts).filter(([,cost])=>cost!==1).sort(([a],[b])=>a.localeCompare(b))]);
  let cache=marchPathCache.get(state.worldTiles);
  if(!cache){cache=new Map();marchPathCache.set(state.worldTiles,cache);}
  const remember=(path:string[]|null):string[]|null=>{
    if(cache!.size>=MAX_CACHED_PATHS_PER_WORLD)cache!.delete(cache!.keys().next().value!);
    cache!.set(cacheKey,path?[...path]:null);
    return path;
  };
  if(cache.has(cacheKey)){const path=cache.get(cacheKey);return path?[...path]:null;}
  const start=tiles.get(keyOf(origin)),goal=tiles.get(keyOf(destination));if(!start||!goal||start.terrain === "ocean" || start.terrain === "shallow_water" || goal.terrain === "ocean" || goal.terrain === "shallow_water")return remember(null);
  const startKey=keyOf(origin),goalKey=keyOf(destination);
  const distances=new Map<string,number>([[startKey,0]]),steps=new Map<string,number>([[startKey,0]]),previous=new Map<string,string|null>([[startKey,null]]);
  const queue=new MinQueue();queue.push({key:startKey,x:start.x,y:start.y,cost:0,steps:0});
  const offsets=[{x:0,y:-1},{x:-1,y:0},{x:1,y:0},{x:0,y:1}];
  while(queue.size){const current=queue.pop()!;if(current.cost!==distances.get(current.key)||current.steps!==steps.get(current.key))continue;if(current.key===goalKey)break;
    for(const offset of offsets){const x=current.x+offset.x,y=current.y+offset.y,nextKey=String(x)+","+String(y),tile=tiles.get(nextKey);if(!tile || tile.terrain === "ocean" || tile.terrain === "shallow_water")continue;
      const currentTile=tiles.get(current.key)!;
      const edgeCost=((terrainCosts[currentTile.terrain]??1)+(terrainCosts[tile.terrain]??1))/2;
      const nextCost=current.cost+edgeCost,nextSteps=current.steps+1,oldCost=distances.get(nextKey),oldSteps=steps.get(nextKey);
      if(oldCost!==undefined&&(nextCost>oldCost||(nextCost===oldCost&&nextSteps>=oldSteps!)))continue;
      distances.set(nextKey,nextCost);steps.set(nextKey,nextSteps);previous.set(nextKey,current.key);queue.push({key:nextKey,x,y,cost:nextCost,steps:nextSteps});
    }
  }
  if(!distances.has(goalKey))return remember(null);const path:string[]=[];let current:string|null=goalKey;while(current!==null){path.push(current);current=previous.get(current)??null;}return remember(path.reverse());
}
// World terrain is immutable during a campaign. Cache connected components by
// the worldTiles array so every AI query reuses one map-wide connectivity pass.
const marchConnectivityCache = new WeakMap<object, ReadonlyMap<string, number>>();

/** Ownership changes replace the tile array but never change march terrain. */
export function inheritMarchTerrainCaches(previous: GameState, next: GameState): void {
  const oldTiles = previous.worldTiles, newTiles = next.worldTiles;
  const index = marchTileIndexCache.get(oldTiles);
  const paths = marchPathCache.get(oldTiles);
  const connectivity = marchConnectivityCache.get(oldTiles);
  if (index) marchTileIndexCache.set(newTiles, index);
  if (paths) marchPathCache.set(newTiles, paths);
  if (connectivity) marchConnectivityCache.set(newTiles, connectivity);
}

function getMarchConnectivity(state: GameState): ReadonlyMap<string, number> {
  const worldTiles = state.worldTiles;
  const cached = marchConnectivityCache.get(worldTiles);
  if (cached) return cached;

  const tiles = getMarchTileIndex(state);
  const componentByTile = new Map<string, number>();
  const offsets = [{x:0,y:-1},{x:-1,y:0},{x:1,y:0},{x:0,y:1}];
  let nextComponent = 0;

  for (const tile of worldTiles) {
    const startKey = keyOf(tile);
    if (componentByTile.has(startKey) || tile.terrain === "ocean" || tile.terrain === "shallow_water") continue;
    const component = ++nextComponent;
    componentByTile.set(startKey, component);
    const queue = [tile];
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head];
      for (const offset of offsets) {
        const nextKey = String(current.x + offset.x) + "," + String(current.y + offset.y);
        if (componentByTile.has(nextKey)) continue;
        const next = tiles.get(nextKey);
        if (!next || next.terrain === "ocean" || next.terrain === "shallow_water") continue;
        componentByTile.set(nextKey, component);
        queue.push(next);
      }
    }
  }

  marchConnectivityCache.set(worldTiles, componentByTile);
  return componentByTile;
}

/** Checks default march reachability in O(1) after one connectivity pass per world. */
export function canMarchReach(
  state: GameState,
  origin: {x:number;y:number},
  destination: {x:number;y:number},
): boolean {
  const components = getMarchConnectivity(state);
  const originComponent = components.get(keyOf(origin));
  return originComponent !== undefined && originComponent === components.get(keyOf(destination));
}
