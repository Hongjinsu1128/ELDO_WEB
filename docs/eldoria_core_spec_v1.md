# ELDORIA CORE SPEC (v1.0) — 전투·봉신 코드 통합본

> 원본: 사용자 제공 `ELDORIA CORE SPEC (v1.0)`
> 통합 대상: `gemini-code-1797086526994.ts` (전투 엔진), `gemini-code-1797086533799.ts` (봉신 통치 엔진)
> 원칙: 원본 규칙과 코드의 수치를 임의로 변경하지 않았습니다. 기존 `eldoria_setting_v04.md`와 상충하거나 추가 결정이 필요한 항목은 문서 끝의 **정합성 확인 사항**에 따로 기록했습니다.

---

## 1. 월드 및 자원 구조

- 대륙 크기: 30x30 (총 900 타일), 9개 권역(각 10x10), 세력 수 45~54개.
- 기본 자원(5종): 목재(wood), 석재(stone), 철광(iron), 식량(food), 금화(gold).
- 유산 체계:
  - 가문 유산(20개): 공작(3), 후작(4), 백작(5), 자작(4), 남작(4). 중립 마을 점령으로 확보.
  - 황실 유산(4대 고대 유적 유형, 총 27~36개): 공성 병기 동반 공략 필요. 황실 특수 병종 + 전역 버프 유물 제공.

## 2. 기본 병종 기준치 (1유닛)

| 병종 | ATK | DEF_INF | DEF_CAV | SPD | CARRY | FOOD |
|---|---:|---:|---:|---:|---:|---:|
| 창병(spearman) | 35 | 45 | 70 | 6 | 40 | 1 |
| 궁수(archer) | 60 | 35 | 20 | 6 | 25 | 1 |
| 경기병(cavalry) | 95 | 20 | 45 | 14 | 80 | 2 |
| 공성추(ram) | 30 | 20 | 20 | 4 | 0 | 2 |
| 투석기(catapult) | 55 | 10 | 10 | 3 | 0 | 3 |

## 3. 출병 명령 및 전투 규칙

1. 약탈(raid): 피해 비율 교전, 공성 미적용, 잔여 적재량만큼 자원 노획 후 귀환.
2. 기습 타격(skirmish): 한쪽 40~50% 손실 시 교전 종료, 공성추·투석기 부분 발동, 충성도 소폭 삭감(점령 불가).
3. 전면 공격(assault): 한쪽 전멸(100%)까지 교전, 공성추·투석기 전체 발동, 충성도 삭감 및 0 이하 시 점령.
4. 지원 주둔(reinforce): 아군/휘하 거점 방어 합산, 식량 유지비는 출병주 부담.
5. 휘하 세력 협공(vassal_strike): 대영주 이상 가능, 봉신 공납 정책 및 불만도에 따른 파병/거부 판정.

### 3.1 전투 엔진 코드

아래 코드는 제공된 전투 TypeScript를 해당 규칙 절에 원문 그대로 수록한 것입니다.

```ts
export type MarchCommand =
  | 'raid'
  | 'skirmish'
  | 'assault'
  | 'reinforce'
  | 'vassal_strike';

export type UnitKind = 'spearman' | 'archer' | 'cavalry' | 'ram' | 'catapult';

export type TerrainType = 'plains' | 'highland' | 'forest' | 'snow';

export interface UnitForce {
  spearman: number;
  archer: number;
  cavalry: number;
  ram: number;
  catapult: number;
}

export interface CombatInput {
  command: Exclude<MarchCommand, 'reinforce'>;
  attacker: UnitForce;
  defender: UnitForce;
  wallLevel: number;
  targetBuildingLevel: number;
  loyalty: number;
  terrain: TerrainType;
  isDefenderGarrison?: boolean;
  skirmishCapRatio?: number; // 0.40 ~ 0.50 사이 값 (기본 0.45)
}

export interface CombatOutput {
  winner: 'attacker' | 'defender' | 'draw';
  lossRatioAttacker: number;
  lossRatioDefender: number;
  wallReduction: number;
  buildingDamage: number;
  loyaltyDelta: number;
  captured: boolean;
}

const COUNTER_MATRIX: Record<UnitKind, Partial<Record<UnitKind, number>>> = {
  spearman: { cavalry: 1.35 },
  archer: { spearman: 1.30, ram: 1.25 },
  cavalry: { archer: 1.35, ram: 1.50, catapult: 1.50 },
  ram: {
    spearman: 0.60,
    archer: 0.60,
    cavalry: 0.60,
    ram: 0.60,
    catapult: 0.60,
  },
  catapult: { spearman: 1.20 },
};

function getTerrainMods(terrain: TerrainType) {
  switch (terrain) {
    case 'plains':
      return { cavAtk: 1.12, defMult: 1.0, marchMult: 1.0 };
    case 'highland':
      return { cavAtk: 0.88, defMult: 1.12, marchMult: 1.0 };
    case 'forest':
      return { cavAtk: 1.0, archerAtk: 1.10, defMult: 1.0, siegeSpeedMult: 0.88 };
    case 'snow':
      return { cavAtk: 1.0, defMult: 1.10, marchMult: 0.90 };
  }
}

export function resolveCombat(input: CombatInput): CombatOutput {
  const terrainMod = getTerrainMods(input.terrain);
  const archerAtkMod = (input.terrain === 'forest' ? 1.10 : 1.0);

  // 1. 공격 측 유효 공격력 산출 (대표 방어 병력 분포 기준 가중 적용)
  const defTotal =
    input.defender.spearman +
    input.defender.archer +
    input.defender.cavalry +
    input.defender.ram +
    input.defender.catapult;

  const cavShare = defTotal > 0 ? input.defender.cavalry / defTotal : 0.33;
  const infShare = defTotal > 0 ? input.defender.spearman / defTotal : 0.34;
  const rangedOrSiegeShare = Math.max(0, 1 - cavShare - infShare);

  const atkPower =
    input.attacker.spearman *
      35 *
      (cavShare * (COUNTER_MATRIX.spearman.cavalry ?? 1) + (1 - cavShare)) +
    input.attacker.archer *
      60 *
      archerAtkMod *
      (infShare * (COUNTER_MATRIX.archer.spearman ?? 1) +
        rangedOrSiegeShare * (COUNTER_MATRIX.archer.ram ?? 1) +
        cavShare) +
    input.attacker.cavalry *
      95 *
      terrainMod.cavAtk *
      ((1 - cavShare - infShare) * (COUNTER_MATRIX.cavalry.archer ?? 1) +
        rangedOrSiegeShare * (COUNTER_MATRIX.cavalry.ram ?? 1) +
        (cavShare + infShare)) +
    input.attacker.ram * 30 * (COUNTER_MATRIX.ram.spearman ?? 0.6) +
    input.attacker.catapult *
      55 *
      (infShare * (COUNTER_MATRIX.catapult.spearman ?? 1) + (1 - infShare));

  // 2. 방어 측 유효 방어력 산출 (성벽 레벨당 +4%, 궁수 수성 +15%, 지형 보정)
  const wallMult = 1 + Math.max(0, input.wallLevel) * 0.04;
  const archerDefMult = input.isDefenderGarrison ? 1.15 : 1.0;

  const defPower =
    (input.defender.spearman * 58 +
      input.defender.archer * 28 * archerDefMult +
      input.defender.cavalry * 33 +
      input.defender.ram * 20 +
      input.defender.catapult * 10) *
    wallMult *
    terrainMod.defMult;

  const safeDef = Math.max(1, defPower);
  const powerRatio = atkPower / safeDef;

  // 3. 출병 명령별 교전 한도 및 피해 비율 결정
  let lossRatioAttacker = 0;
  let lossRatioDefender = 0;
  let siegeEffectiveness = 0;

  if (input.command === 'raid') {
    const rawAtkLoss = Math.min(0.65, 0.25 / Math.max(0.4, powerRatio));
    const rawDefLoss = Math.min(0.65, 0.25 * Math.min(2.2, powerRatio));
    lossRatioAttacker = Number(rawAtkLoss.toFixed(3));
    lossRatioDefender = Number(rawDefLoss.toFixed(3));
    siegeEffectiveness = 0;
  } else if (input.command === 'skirmish') {
    const cap = Math.min(0.5, Math.max(0.4, input.skirmishCapRatio ?? 0.45));
    if (powerRatio >= 1) {
      lossRatioDefender = cap;
      lossRatioAttacker = Number((cap / Math.min(2.5, powerRatio)).toFixed(3));
    } else {
      lossRatioAttacker = cap;
      lossRatioDefender = Number((cap * Math.max(0.4, powerRatio)).toFixed(3));
    }
    siegeEffectiveness = cap; // 40~50% 부분 발동
  } else {
    // assault 또는 vassal_strike (전면 교전 기준)
    if (powerRatio >= 1) {
      lossRatioDefender = 1.0;
      lossRatioAttacker = Number(Math.min(0.95, 0.45 / Math.sqrt(powerRatio)).toFixed(3));
      siegeEffectiveness = 1.0;
    } else {
      lossRatioAttacker = 1.0;
      lossRatioDefender = Number(Math.min(0.95, 0.45 * Math.sqrt(powerRatio)).toFixed(3));
      siegeEffectiveness = 0;
    }
  }

  // 4. 공성추 성벽 삭감 & 투석기 건물 파괴
  const wallReduction =
    input.wallLevel > 0 && siegeEffectiveness > 0
      ? Math.floor(
          (input.attacker.ram * siegeEffectiveness) / (input.wallLevel * 4)
        )
      : 0;

  const survivingCatapults = Math.floor(
    input.attacker.catapult * (1 - lossRatioAttacker)
  );
  const buildingDamage =
    input.targetBuildingLevel > 0 && siegeEffectiveness > 0
      ? Math.floor(
          (survivingCatapults * siegeEffectiveness) /
            (input.targetBuildingLevel * 5)
        )
      : 0;

  // 5. 충성도 삭감 및 점령 판정
  let loyaltyDelta = 0;
  if (input.command === 'skirmish' && lossRatioDefender > lossRatioAttacker) {
    loyaltyDelta = -Math.max(3, Math.floor(10 * siegeEffectiveness + buildingDamage * 4));
  } else if (
    (input.command === 'assault' || input.command === 'vassal_strike') &&
    lossRatioDefender >= 1.0
  ) {
    const baseDrop = 20 + Math.floor((1 - lossRatioAttacker) * 15);
    loyaltyDelta = -(baseDrop + buildingDamage * 5);
  }

  const nextLoyalty = input.loyalty + loyaltyDelta;
  const captured = input.command === 'assault' && nextLoyalty <= 0;

  const winner: CombatOutput['winner'] =
    lossRatioDefender > lossRatioAttacker
      ? 'attacker'
      : lossRatioAttacker > lossRatioDefender
      ? 'defender'
      : 'draw';

  return {
    winner,
    lossRatioAttacker,
    lossRatioDefender,
    wallReduction,
    buildingDamage,
    loyaltyDelta,
    captured,
  };
}
```

## 4. 통치 위계 및 봉신

- 위계: 영주(1단계) -> 대영주(2단계) -> 왕(3단계).
- 봉신 편입: 종속 수락 점수 100점 이상 시 성립.
- 공납 정책: 관대(10%, 불만도 -2/h, 파병 40%), 표준(20%, 불만도 0/h, 파병 25%), 강압(35%, 불만도 +3/h, 파병 10%).
- 불만도(0~100): 0~39 충성 / 40~69 동요 / 70~89 이탈 임박 / 90~100 반란.

### 4.1 봉신 통치 엔진 코드

아래 코드는 제공된 봉신 TypeScript를 통치 위계·수락 점수·공납·불만도 처리 절에 원문 그대로 수록한 것입니다.

```ts
export type RulerRank = 'lord' | 'grand_lord' | 'king';
export type TributePolicy = 'generous' | 'standard' | 'harsh';
export type VassalState = 'loyal' | 'restless' | 'disloyal' | 'rebellion';

export interface RulerProfile {
  settlements: number;
  regionsControlled: number;
  prestige: number;
  familyHeirlooms: number;
  imperialHeirlooms: number;
}

export interface VassalRecord {
  vassalId: string;
  policy: TributePolicy;
  discontent: number; // 0 ~ 100
  powerRatio: number; // 종주국 전력 / 봉신 전력
  hasExistingOverlord: boolean;
  overlordPrestigeHigher: boolean;
  isAdjacent: boolean;
  sharesEnemy: boolean;
  warPressure: number; // 0 ~ 50
}

export function getRulerRank(profile: RulerProfile): RulerRank {
  if (
    profile.settlements >= 8 &&
    profile.regionsControlled >= 2 &&
    profile.prestige >= 1200 &&
    profile.familyHeirlooms >= 5 &&
    profile.imperialHeirlooms >= 2
  ) {
    return 'king';
  }
  if (
    profile.settlements >= 3 &&
    profile.prestige >= 300 &&
    profile.familyHeirlooms >= 2
  ) {
    return 'grand_lord';
  }
  return 'lord';
}

export function getMaxVassals(rank: RulerRank): number {
  switch (rank) {
    case 'lord':
      return 0;
    case 'grand_lord':
      return 3;
    case 'king':
      return 8;
  }
}

export function calculateAcceptanceScore(
  rank: RulerRank,
  vassal: Pick<
    VassalRecord,
    | 'powerRatio'
    | 'warPressure'
    | 'isAdjacent'
    | 'sharesEnemy'
    | 'hasExistingOverlord'
    | 'overlordPrestigeHigher'
  >
): number {
  const powerScore = Math.min(75, Math.max(0, vassal.powerRatio * 25));
  const rankBonus = rank === 'king' ? 45 : rank === 'grand_lord' ? 15 : 0;
  const warScore = Math.min(50, Math.max(0, vassal.warPressure));
  const geoScore =
    (vassal.isAdjacent ? 15 : 0) + (vassal.sharesEnemy ? 15 : 0);
  const overlordPenalty = vassal.hasExistingOverlord
    ? vassal.overlordPrestigeHigher
      ? -20
      : -40
    : 0;

  return Math.round(
    powerScore + rankBonus + warScore + geoScore + overlordPenalty
  );
}

export function getPolicyParams(policy: TributePolicy) {
  switch (policy) {
    case 'generous':
      return { tributeRate: 0.10, discontentPerHour: -2, strikeDispatchRate: 0.40 };
    case 'standard':
      return { tributeRate: 0.20, discontentPerHour: 0, strikeDispatchRate: 0.25 };
    case 'harsh':
      return { tributeRate: 0.35, discontentPerHour: 3, strikeDispatchRate: 0.10 };
  }
}

export function getVassalState(discontent: number): VassalState {
  if (discontent >= 90) return 'rebellion';
  if (discontent >= 70) return 'disloyal';
  if (discontent >= 40) return 'restless';
  return 'loyal';
}

export function tickVassalHour(
  vassal: VassalRecord,
  hourlyProduction: Record<'wood' | 'stone' | 'iron' | 'food' | 'gold', number>
) {
  const policyParams = getPolicyParams(vassal.policy);
  let nextDiscontent = Math.min(
    100,
    Math.max(0, vassal.discontent + policyParams.discontentPerHour)
  );

  if (vassal.powerRatio < 1.5) {
    nextDiscontent = Math.min(100, nextDiscontent + 4);
  }

  const state = getVassalState(nextDiscontent);
  const tributeMultiplier =
    state === 'loyal'
      ? 1.0
      : state === 'restless'
      ? 0.75
      : 0.0; // 이탈 임박 및 반란 시 공납 중단

  const effectiveRate = policyParams.tributeRate * tributeMultiplier;
  const tribute = {
    wood: Math.floor(hourlyProduction.wood * effectiveRate),
    stone: Math.floor(hourlyProduction.stone * effectiveRate),
    iron: Math.floor(hourlyProduction.iron * effectiveRate),
    food: Math.floor(hourlyProduction.food * effectiveRate),
    gold: Math.floor(hourlyProduction.gold * effectiveRate),
  };

  return {
    nextDiscontent,
    state,
    tribute,
    strikeRefusalChance: state === 'restless' ? 0.30 : 0,
    independenceCheckChance: state === 'disloyal' ? 0.15 : 0,
    rebelsNow: state === 'rebellion',
  };
}
```

## 5. 정합성 확인 사항 (최신 기준 채택 및 잔여 차이)

다음 항목 중 왕 즉위/통치 위계는 CORE SPEC v1.0을 최신 기준으로 채택했습니다. 나머지 설정 충돌은 별도 기획 결정 전까지 유지합니다.

| 항목 | 업로드된 CORE SPEC v1.0 | 기존 eldoria_setting_v04.md / 로드맵 |
|---|---|---|
| 대륙 크기·권역 | 30x30, 9개 권역(10x10) | 4개 기후대 중심 월드맵 설명 |
| 가문 유산 수 | 20개 (작위별 3+4+5+4+4) | 18개 |
| 기본 병종 방어 기준 | 병종별 DEF_INF / DEF_CAV 표 | 설정집은 개념 중심, 기존 코드/상수 확인 필요 |
| 왕 즉위/통치 위계 기준 | CORE SPEC v1.0 기준을 구현에 채택: 왕은 거점 8+, 9권역 중 2+, 명성 1200+, 가문 유산 5+, 황실 유산 2+; 대영주는 거점 3+, 명성 300+, 가문 유산 2+ | 설정집 v0.4의 12거점·가문 유산 3·황실 유산 1·세력 점수·의식 비용은 구 기준으로 대체 |
| 봉신 수 | 코드상 영주 0, 대영주 3, 왕 8 | 기존 설정집은 상한 수치 미기재 |
| 수락 점수 산식 | 코드 함수로 산출, 편입 임계치 100점 | 설정집은 100점 이상 성립만 명시 |
| 전투 수식 | 제공 코드의 공격/방어·손실·공성·충성도 계산 | 설정집은 전투 원칙만 서술 |

### 5.1 구현/연동 시 확인할 코드 계약

- `resolveCombat`은 `reinforce`를 입력으로 받지 않습니다. 지원 주둔은 전투 전 방어 병력 합산 단계에서 처리해야 합니다.
- `vassal_strike`은 전면 교전 수식을 사용하지만, 코드상 점령 플래그(`captured`)는 `assault` 명령에만 설정됩니다.
- 봉신 코드의 `strikeDispatchRate`, `strikeRefusalChance`, `independenceCheckChance`는 확률/정책 값을 반환하는 수준이며, 실제 난수 판정·파병·독립·반란 상태 전이는 별도 호출부에서 연결해야 합니다.
- `tickVassalHour`는 시간당 공납액과 다음 불만도/상태를 계산해 반환합니다. 이 반환값을 세력 자원에 반영하고 봉신 레코드에 저장하는 처리는 호출부 책임입니다.
- 이 문서는 코드 수록과 규칙 정리를 위한 통합 문서입니다. 저장소의 실행 코드나 기존 설정집/로드맵 값을 변경하지 않습니다.
