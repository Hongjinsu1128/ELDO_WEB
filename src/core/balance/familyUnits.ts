import { BASE_UNIT_ARCHETYPES } from "./unitArchetypes";
/** Canonical family/imperial special-unit definitions and balance validation. S1-S9 have runtime hooks. */
export type FamilyUnitBaseClass = "spearman"|"archer"|"cavalry"|"ram"|"catapult";
export type FamilyRegion = "north"|"south"|"west"|"east"|"northwest"|"northeast"|"southwest"|"southeast";
export interface FamilyUnitStats { attack:number; infantryDefense:number; cavalryDefense:number; speed:number; carry:number; foodUpkeep:number }
export type FamilyUnitSpecialRule =
 | {code:"S1";kind:"terrain_modifier";terrain:"plains"|"highland"|"forest"|"snow";stat:"attack"|"defense";multiplier:number}
 | {code:"S3";kind:"raid_loss_multiplier";multiplier:number}
 | {code:"S4";kind:"raid_carry_multiplier";multiplier:number}
 | {code:"S5";kind:"gold_upkeep_per_hour";amount:number}
 | {code:"S6";kind:"wall_damage_divisor";from:number;to:number}
 | {code:"S7";kind:"ignore_terrain_movement_penalty";terrain:"snow"}
 | {code:"S8";kind:"relic_discovery_bonus"}
 | {code:"S9";kind:"wall_defense_per_level";from:number;to:number}
;
export interface FamilySpecialUnitDefinition {
 unitId:string; familyId:string; familyName:string; unitName:string; region:FamilyRegion;
 baseClass:FamilyUnitBaseClass; role:string; stats:FamilyUnitStats; budgetLimit:1.15|1.35;
 costMultiplier:number; trainingTimeMultiplier:number; scoutingSpeedException?:boolean;
 specialRule:FamilyUnitSpecialRule|null;
}
export const FAMILY_UNIT_BASE_STATS:Readonly<Record<FamilyUnitBaseClass,FamilyUnitStats>> =
 Object.fromEntries(Object.entries(BASE_UNIT_ARCHETYPES).map(([unitId, unit]) => [unitId, {
  attack:unit.stats.attack,infantryDefense:unit.stats.infantryDefense,
  cavalryDefense:unit.stats.cavalryDefense,speed:unit.stats.speed,
  carry:unit.stats.carry,foodUpkeep:unit.stats.foodUpkeep,
 }])) as Record<FamilyUnitBaseClass,FamilyUnitStats>;
const s=(attack:number,infantryDefense:number,cavalryDefense:number,speed:number,carry:number,foodUpkeep:number):FamilyUnitStats=>({attack,infantryDefense,cavalryDefense,speed,carry,foodUpkeep});
const S1=(terrain:"plains"|"highland"|"forest"|"snow",stat:"attack"|"defense",multiplier=1.1):FamilyUnitSpecialRule=>({code:"S1",kind:"terrain_modifier",terrain,stat,multiplier});
const S4=(multiplier:number):FamilyUnitSpecialRule=>({code:"S4",kind:"raid_carry_multiplier",multiplier});
const F=(n:number,familyName:string,unitName:string,region:FamilyRegion,baseClass:FamilyUnitBaseClass,role:string,stats:FamilyUnitStats,cost:number,rule:FamilyUnitSpecialRule|null,scouting=false):FamilySpecialUnitDefinition=>({unitId:`house_special_${String(n).padStart(2,"0")}`,familyId:`house_${String(n).padStart(2,"0")}`,familyName,unitName,region,baseClass,role,stats,budgetLimit:1.15,costMultiplier:cost,trainingTimeMultiplier:cost,specialRule:rule,scoutingSpeedException:scouting||undefined});
export const FAMILY_SPECIAL_UNITS:readonly FamilySpecialUnitDefinition[]=[
 F(1,"발렌시아","왕실 근위 성기사","west","cavalry","정예 타격·방어 겸비 기병",s(100,28,55,12,60,3),1.6,null),
 F(2,"로렌스","풍요의 호위 창기병","west","cavalry","보급·약탈 호위",s(70,28,63,13,120,2),1.3,S4(1.5)),
 F(3,"크로포드","철갑 돌파 랜서","west","cavalry","돌격 종결",s(115,15,30,13,60,3),1.5,S1("plains","attack")),
 F(4,"벨몬트","성채 수호 기사단","west","spearman","성채 방어",s(35,55,75,5,30,2),1.4,{code:"S9",kind:"wall_defense_per_level",from:.04,to:.08}),
 F(5,"하트포드","평원 질풍 기마궁수","west","archer","기동 사격",s(62,25,18,11,45,2),1.3,S1("plains","attack"),true),
 F(6,"스투르손","빙벽 철갑 방패병","north","spearman","최후방 방어병",s(25,60,80,5,20,2),1.4,S1("snow","defense")),
 F(7,"그림손","설원 광전 도끼병","north","spearman","보병 돌격",s(49,27,42,6,50,2),1.3,null),
 F(8,"울프하임","서리늑대 척후 기수","north","cavalry","정찰·급습",s(57,15,30,18,40,2),1,{code:"S7",kind:"ignore_terrain_movement_penalty",terrain:"snow"},true),
 F(9,"바스케스","황금수로 용병검객","south","spearman","용병 중보병",s(49,40,42,7,35,1),1.3,{code:"S5",kind:"gold_upkeep_per_hour",amount:.2}),
 F(10,"모랄레스","독안개 밀림 사수","south","archer","숲 매복",s(68,25,12,6,20,1),1.3,S1("forest","attack")),
 F(11,"델가도","삼각주 강습 척후병","south","archer","약탈 중심 경병",s(50,30,25,9,50,1),1.1,S4(1.25),true),
 F(12,"아르든","적철 중장 공병대","east","ram","튼튼한 공성",s(31,26,26,4,0,3),1.5,{code:"S6",kind:"wall_damage_divisor",from:4,to:3.6}),
 F(13,"케인","단애 산악 석뇨수","east","archer","고지 화력",s(72,28,18,5,20,1),1.4,S1("highland","defense")),
 F(14,"바렌트","유적 탐사 파수병","east","spearman","방어·탐사 보조",s(30,50,60,6,30,1),1.2,{code:"S8",kind:"relic_discovery_bonus"}),
 F(15,"아이언가드","철혈 중장 기사","northwest","cavalry","방어형 정예 기병",s(90,28,63,10,50,3),1.7,null),
 F(16,"스톤헬름","암벽 수성 포병대","northeast","catapult","수성 포병",s(58,14,14,3,0,3),1.5,{code:"S9",kind:"wall_defense_per_level",from:.04,to:.05}),
 F(17,"멀리건","황금가도 호송 기병대","southwest","cavalry","대규모 약탈·물자 수송",s(60,25,45,14,150,2),1.2,S4(1.875)),
 F(18,"크로우웰","변방 그림자 추적자","southeast","archer","습격",s(65,21,15,10,35,1),1.3,{code:"S3",kind:"raid_loss_multiplier",multiplier:.8},true),
];
export const IMPERIAL_SPECIAL_UNITS:readonly FamilySpecialUnitDefinition[]=[
 {unitId:"imperial_aurelium_guard_infantry",familyId:"imperial_legacy_guard",familyName:"제국 유산",unitName:"아우렐리움 근위보병",region:"west",baseClass:"spearman",role:"정예 방어 보병",stats:s(45,60,55,6,30,2),budgetLimit:1.35,costMultiplier:2,trainingTimeMultiplier:2,specialRule:null},
 {unitId:"imperial_aurelium_archer",familyId:"imperial_legacy_archer",familyName:"제국 유산",unitName:"아우렐리움 제국 궁병",region:"south",baseClass:"archer",role:"정예 원거리 공격",stats:s(75,25,15,7,20,2),budgetLimit:1.35,costMultiplier:2,trainingTimeMultiplier:2,specialRule:null},
 {unitId:"imperial_aurelium_heavy_cavalry",familyId:"imperial_legacy_aurelium",familyName:"제국 유산",unitName:"아우렐리움 중장기갑병",region:"north",baseClass:"cavalry",role:"순수 정예 기병",stats:s(126,28,63,10,60,4),budgetLimit:1.35,costMultiplier:2.5,trainingTimeMultiplier:2.5,specialRule:null},
 {unitId:"imperial_ancient_repeating_ballista",familyId:"imperial_legacy_ballista",familyName:"제국 유산",unitName:"고대 연발 노포대",region:"east",baseClass:"archer",role:"정예 원거리 화력",stats:s(84,30,20,5,13,3),budgetLimit:1.35,costMultiplier:2.2,trainingTimeMultiplier:2.2,specialRule:null},
];
export const ALL_FAMILY_SPECIAL_UNITS:readonly FamilySpecialUnitDefinition[]=[...FAMILY_SPECIAL_UNITS,...IMPERIAL_SPECIAL_UNITS];

export interface FamilyRegionModifiers {
 readonly attack?:number;
 readonly infantryDefense?:number;
 readonly cavalryDefense?:number;
 readonly speed?:number;
}
const REGION_BASE_PASSIVES:Readonly<Record<"north"|"south"|"west"|"east",Readonly<Partial<Record<FamilyUnitBaseClass,FamilyRegionModifiers>>>>> = {
 north:{spearman:{infantryDefense:1.08,cavalryDefense:1.08}},
 south:{archer:{speed:1.1}},
 west:{cavalry:{attack:1.06}},
 east:{archer:{attack:1.05},ram:{attack:1.08},catapult:{attack:1.08}},
};
const REGION_COMPONENTS:Readonly<Record<FamilyRegion,readonly ("north"|"south"|"west"|"east")[]>>={
 north:["north"],south:["south"],west:["west"],east:["east"],
 northwest:["north","west"],northeast:["north","east"],
 southwest:["south","west"],southeast:["south","east"],
};
/** Boundary houses receive half of each adjacent region passive. */
export function getFamilyRegionModifiers(region:FamilyRegion,baseClass:FamilyUnitBaseClass):FamilyRegionModifiers{
 const result:Record<string,number>={};
 const regions=REGION_COMPONENTS[region];
 for(const zone of regions){
  const modifiers=REGION_BASE_PASSIVES[zone][baseClass];
  if(!modifiers)continue;
  const factor=regions.length === 2 ? 0.5 : 1;
  for(const [key,value] of Object.entries(modifiers)){
   result[key]=1+((result[key]??1)-1)+(value!-1)*factor;
  }
 }
 return result as FamilyRegionModifiers;
}
/** Returns the product of applicable regional and special-rule combat multipliers. */
export function getFamilyUnitModifierProduct(unit:FamilySpecialUnitDefinition,terrainMultiplier=1):number{
 const regional=getFamilyRegionModifiers(unit.region,unit.baseClass);
 const regionProduct=Math.max(1,...Object.values(regional).filter((value):value is number=>typeof value==="number"));
 const special=unit.specialRule?.code==="S1"?unit.specialRule.multiplier:1;
 return regionProduct*special*terrainMultiplier;
}

export function getFamilySpecialUnit(unitId:string):FamilySpecialUnitDefinition|undefined{return ALL_FAMILY_SPECIAL_UNITS.find(unit=>unit.unitId===unitId);}

/** Maps each generated imperial ruin to one of the four canonical imperial legacy units. */
export function getImperialSpecialUnitForLegacyId(legacyId:string):FamilySpecialUnitDefinition|undefined {
 const match=/^imperial_legacy_(\d+)$/.exec(legacyId);
 if(!match)return undefined;
 const index=Number(match[1]);
 if(!Number.isSafeInteger(index)||index<1||index>IMPERIAL_SPECIAL_UNITS.length)return undefined;
 return IMPERIAL_SPECIAL_UNITS[index-1];
}
function budgetScore(stats:FamilyUnitStats):number{return stats.attack+(stats.infantryDefense+stats.cavalryDefense)/2;}
function withinFortyPercent(value:number,base:number):boolean{return value>=base*.6-1e-9&&value<=base*1.4+1e-9;}
function withinThirtyPercent(value:number,base:number):boolean{return value>=base*.7-1e-9&&value<=base*1.3+1e-9;}
/** Implements the brief's budget, weakness, class-variation, carry and cost/time rules. */
export function validateFamilySpecialUnits(units:readonly FamilySpecialUnitDefinition[]=ALL_FAMILY_SPECIAL_UNITS):string[]{
 const errors:string[]=[];const family=units.filter(u=>u.familyId.startsWith("house_"));const imperial=units.filter(u=>u.familyId.startsWith("imperial_"));
 if(family.length!==18)errors.push(`Expected 18 family variants, received ${family.length}.`);
 if(imperial.length!==4)errors.push(`Expected 4 imperial legacy variants, received ${imperial.length}.`);
 if(new Set(units.map(u=>u.unitId)).size!==units.length)errors.push("Unit IDs must be unique.");
 if(new Set(family.map(u=>u.familyId)).size!==18)errors.push("Each of the 18 houses must have exactly one unique special unit.");
 for(const u of units){
  const base=FAMILY_UNIT_BASE_STATS[u.baseClass],ratio=budgetScore(u.stats)/budgetScore(base);
  if(ratio>u.budgetLimit+1e-9)errors.push(`${u.unitId}: budget ${ratio.toFixed(3)} exceeds ${u.budgetLimit}.`);
  for(const key of ["attack","infantryDefense","cavalryDefense"] as const)if(!withinFortyPercent(u.stats[key],base[key]))errors.push(`${u.unitId}: ${key} exceeds ±40% of its class.`);
  if(!u.scoutingSpeedException&&!withinThirtyPercent(u.stats.speed,base.speed))errors.push(`${u.unitId}: speed exceeds ±30% without scouting exception.`);
  if(base.carry>0&&(u.stats.carry<base.carry*.5||u.stats.carry>base.carry*2))errors.push(`${u.unitId}: carry must be 0.5x–2x class baseline.`);
  if(base.carry===0&&u.stats.carry!==0)errors.push(`${u.unitId}: siege carry must remain zero.`);
  if(u.stats.foodUpkeep<0)errors.push(`${u.unitId}: food upkeep cannot be negative.`);
  const minCost=Math.max(1,ratio*1.1);
  if(u.costMultiplier+1e-9<minCost)errors.push(`${u.unitId}: cost multiplier below ${minCost.toFixed(3)}.`);
  if(Math.abs(u.trainingTimeMultiplier-u.costMultiplier)>1e-9)errors.push(`${u.unitId}: training time must equal cost multiplier.`);
  const weakness=(["attack","infantryDefense","cavalryDefense","speed","carry"] as const).some(k=>base[k]>0&&u.stats[k]<=base[k]*.85)
   ||u.stats.foodUpkeep>=base.foodUpkeep+1||u.costMultiplier>minCost+1e-9;
  if(!weakness)errors.push(`${u.unitId}: at least one measurable weakness is required.`);
  if(u.specialRule&& !["S1","S3","S4","S5","S6","S7","S8","S9"].includes(u.specialRule.code))errors.push(`${u.unitId}: special rule is outside the catalogue.`);
  if(getFamilyUnitModifierProduct(u)>1.25+1e-9)errors.push(`${u.unitId}: combined regional/special modifier exceeds the 1.25 cap.`);
 }
 return errors;
}


/** Base duration for a successful ancient-ruin excavation, measured in game seconds. */
export const RELIC_EXCAVATION_BASE_SECONDS = 60 * 60;
/** Barent's S8 unit reduces the excavation duration by 20% when present in the victorious march. */
export const BARRENT_RELIC_EXCAVATION_MULTIPLIER = 0.8;

export function getRelicExcavationDurationSeconds(units: Readonly<Partial<Record<string, number>>>): number {
  const hasBarentExcavationUnit = (units.house_special_14 ?? 0) > 0;
  return RELIC_EXCAVATION_BASE_SECONDS
    * (hasBarentExcavationUnit ? BARRENT_RELIC_EXCAVATION_MULTIPLIER : 1);
}
