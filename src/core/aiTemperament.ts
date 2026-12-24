/** Deterministic, non-persisted AI personality values. Disabled by default for save/replay parity. */
export type TemperamentValue=-2|-1|0|1|2;
export interface AiTemperament { readonly ambition:TemperamentValue; readonly means:TemperamentValue; readonly virtue:TemperamentValue }
export type AiTemperamentRegion="north"|"south"|"west"|"east";
export interface AiFactionSeed { readonly factionId:string; readonly region?:AiTemperamentRegion }
export interface AiTemperamentHooks {
 readonly expansionShare:number;
 readonly trainingBatchSize:number;
 readonly vassalAcceptanceAdjustment:number;
 readonly strikeRefusalProbability:number;
 readonly independenceProbability:number;
}
export const AI_TEMPERAMENT_ENABLED=false;
export const AI_TEMPERAMENT_RULES={
 distribution:[{value:-2,weight:.1},{value:-1,weight:.2},{value:0,weight:.4},{value:1,weight:.2},{value:2,weight:.1}] as const,
 maxAbsoluteBudget:4,
 maxExtremeAxes:2,
 survivalFoodHours:6,
 hooks:{
  expansionShare:{ "-2":.3,"-1":.4,"0":.5,"1":.6,"2":.7 },
  trainingBatchSize:{ "-2":3,"-1":4,"0":5,"1":6,"2":8 },
  vassalAcceptanceAdjustment:{ "-2":-12,"-1":-6,"0":0,"1":6,"2":12 },
  strikeRefusalProbability:{ "-2":.2,"-1":.25,"0":.3,"1":.35,"2":.4 },
  independenceProbability:{ "-2":.09,"-1":.12,"0":.15,"1":.18,"2":.21 },
 },
} as const;
const AXES=["ambition","means","virtue"] as const;
const clamp=(n:number):TemperamentValue=>Math.max(-2,Math.min(2,n)) as TemperamentValue;
/** FNV-1a; all randomness is a pure function of explicit inputs. */
export function getTemperamentRoll(input:string):number{
 let hash=0x811c9dc5;
 for(let i=0;i<input.length;i++){hash^=input.charCodeAt(i);hash=Math.imul(hash,0x01000193);}
 return (hash>>>0)/0x1_0000_0000;
}
function sampleAxis(seed:string,factionId:string,axis:typeof AXES[number],retry=0):TemperamentValue{
 const input=retry===0?`${seed}|${factionId}|temperament|${axis}`:`${seed}|${factionId}|temperament|${axis}|retry|${retry}`;
 const roll=getTemperamentRoll(input);
 let cumulative=0;
 for(const entry of AI_TEMPERAMENT_RULES.distribution){
  cumulative+=entry.weight;
  if(roll<cumulative)return entry.value;
 }
 return 2;
}
function applyRegion(value:AiTemperament,region?:AiTemperamentRegion):AiTemperament{
 let {ambition,means,virtue}=value;
 if(region==="north")virtue=clamp(virtue-1);
 if(region==="south"){means=clamp(means+1);virtue=clamp(virtue+1);}
 if(region==="west"){ambition=clamp(ambition+1);means=clamp(means-1);}
 if(region==="east")ambition=clamp(ambition+1);
 return {ambition,means,virtue};
}
function enforceBudget(value:AiTemperament):AiTemperament{
 const next={...value};
 while(AXES.reduce((sum,axis)=>sum+Math.abs(next[axis]),0)>AI_TEMPERAMENT_RULES.maxAbsoluteBudget
  ||AXES.filter(axis=>Math.abs(next[axis])===2).length>AI_TEMPERAMENT_RULES.maxExtremeAxes){
  const axis=[...AXES].sort((a,b)=>Math.abs(next[b])-Math.abs(next[a])||AXES.indexOf(a)-AXES.indexOf(b))[0];
  next[axis]=clamp(next[axis]>0?next[axis]-1:next[axis]+1);
 }
 return next;
}
export function getAiTemperament(worldSeed:string,factionId:string,region?:AiTemperamentRegion):AiTemperament{
 return enforceBudget(applyRegion({
  ambition:sampleAxis(worldSeed,factionId,"ambition"),
  means:sampleAxis(worldSeed,factionId,"means"),
  virtue:sampleAxis(worldSeed,factionId,"virtue"),
 },region));
}
/** Assigns vectors in sorted faction-ID order and deterministically retries collisions. */
export function getAiTemperaments(worldSeed:string,factions:readonly AiFactionSeed[]):Readonly<Record<string,AiTemperament>>{
 const result:Record<string,AiTemperament>={};const used=new Set<string>();
 for(const faction of [...factions].sort((a,b)=>a.factionId<b.factionId?-1:a.factionId>b.factionId?1:0)){
  let value=getAiTemperament(worldSeed,faction.factionId,faction.region);let key=JSON.stringify(value);let retry=0;
  while(used.has(key)&&retry<512){
   retry++;
   const axis=AXES[(retry-1)%AXES.length];
   const raw={...value,[axis]:sampleAxis(worldSeed,faction.factionId,axis,retry)};
   value=enforceBudget(applyRegion(raw,faction.region));key=JSON.stringify(value);
  }
  if(used.has(key)){
   // Finite deterministic fallback: enumerate legal vectors in a fixed order.
   const candidates:AiTemperament[]=[];
   for(let a=-2;a<=2;a++)for(let m=-2;m<=2;m++)for(let v=-2;v<=2;v++){
    const candidate=enforceBudget({ambition:a as TemperamentValue,means:m as TemperamentValue,virtue:v as TemperamentValue});
    candidates.push(candidate);
   }
   const fallback=candidates.map(candidate=>enforceBudget(applyRegion(candidate,faction.region)))
    .find(candidate=>!used.has(JSON.stringify(candidate)));
   if(!fallback)throw new Error("Unable to assign a unique AI temperament vector.");
   value=fallback;key=JSON.stringify(value);
  }
  result[faction.factionId]=value;used.add(key);
 }
 return result;
}
export function getAiTemperamentHooks(value:AiTemperament):AiTemperamentHooks{
 const key=(n:TemperamentValue)=>String(n) as "-2"|"-1"|"0"|"1"|"2";
 return {
  expansionShare:AI_TEMPERAMENT_RULES.hooks.expansionShare[key(value.ambition)],
  trainingBatchSize:AI_TEMPERAMENT_RULES.hooks.trainingBatchSize[key(value.ambition)],
  vassalAcceptanceAdjustment:AI_TEMPERAMENT_RULES.hooks.vassalAcceptanceAdjustment[key(value.means)],
  strikeRefusalProbability:AI_TEMPERAMENT_RULES.hooks.strikeRefusalProbability[key(value.virtue)],
  independenceProbability:AI_TEMPERAMENT_RULES.hooks.independenceProbability[key(value.virtue)],
 };
}
