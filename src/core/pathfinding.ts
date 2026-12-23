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
/** Deterministic four-direction Dijkstra. Unspecified terrain costs default to 1. */
export function findMarchPath(state: GameState, origin: {x:number;y:number}, destination: {x:number;y:number}, terrainCosts: TerrainMovementCosts = {}): string[] | null {
  for(const [terrain,cost] of Object.entries(terrainCosts)){if(!Number.isFinite(cost)||cost<=0)throw new Error("Invalid movement cost for "+terrain+".");}
  const tiles=new Map(state.worldTiles.map(tile=>[keyOf(tile),tile]));
  const start=tiles.get(keyOf(origin)),goal=tiles.get(keyOf(destination));if(!start||!goal||start.terrain === "ocean" || start.terrain === "shallow_water" || goal.terrain === "ocean" || goal.terrain === "shallow_water")return null;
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
  if(!distances.has(goalKey))return null;const path:string[]=[];let current:string|null=goalKey;while(current!==null){path.push(current);current=previous.get(current)??null;}return path.reverse();
}

/** Returns every traversable tile reachable from an origin using the default march rules.
 * This is a single-source flood fill for callers that only need reachability, not a path.
 * Its traversability matches findMarchPath with the default (uniform) terrain costs.
 */
export function findMarchReachableTiles(state: GameState, origin: {x:number;y:number}): ReadonlySet<string> {
  const tiles = new Map(state.worldTiles.map((tile) => [keyOf(tile), tile]));
  const startKey = keyOf(origin);
  const start = tiles.get(startKey);
  if (!start || start.terrain === "ocean" || start.terrain === "shallow_water") return new Set();

  const reachable = new Set<string>([startKey]);
  const queue = [start];
  const offsets = [{x:0,y:-1},{x:-1,y:0},{x:1,y:0},{x:0,y:1}];
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    for (const offset of offsets) {
      const x = current.x + offset.x;
      const y = current.y + offset.y;
      const nextKey = String(x) + "," + String(y);
      if (reachable.has(nextKey)) continue;
      const tile = tiles.get(nextKey);
      if (!tile || tile.terrain === "ocean" || tile.terrain === "shallow_water") continue;
      reachable.add(nextKey);
      queue.push(tile);
    }
  }
  return reachable;
}
