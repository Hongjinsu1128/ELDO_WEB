# 전투 C1 계산식·파라미터·골든 테스트 기준안 v0.4

> 상태: **C1 v0.4 사용자 승인 완료(2026-12-13) / I0–I7 병합 완료; I8 automated property/performance QA 완료; manual QA 대기; G3 non-destructive staging 승인·PR #64 병합**
> 선행 기준: `UNIFIED_COMBAT_RULEBOOK_DRAFT.md` v0.4 — C0 승인
> 범위: 순수 전투 계산과 결과 정산 계약을 수식·경계값·테스트 벡터로 구체화한다.
> 승인: 2026-12-13 사용자 승인으로 이 C1 v0.4를 런타임 구현 기준으로 채택했다. 수치값은 버전 관리되는 밸런스 파라미터이며 불변 법칙이 아니다.
> 경계: 승인에는 production 배포와 실제 v3 세이브 마이그레이션이 포함되지 않는다. 이들은 각각 G4/G3 승인 게이트를 유지한다.

## 1. C1 목적과 원칙

- 규칙의 의미는 C0에서 고정한다. C1은 그 규칙을 계산 가능한 함수로 만든다.
- 모든 계산은 정수 입력과 고정 소수점/유리수 중 하나의 명시적 정밀도 정책을 사용한다. 부동소수점 플랫폼 차이가 결과를 바꾸지 않도록 구현 전 산술 표현을 고정한다.
- 계산 엔진은 순수 함수다. 입력 스냅샷을 변경하지 않고 결과 DTO를 반환한다.
- 결과 적용은 `commandId` 기준 멱등적이며, 병력·자원·영지·충성도·연대기는 단일 트랜잭션으로 반영한다.
- 모든 파라미터는 `BalanceParameterVersion`에 포함한다. 아래 값은 초기 기준 후보이며 밸런스 패치로 바꿀 수 있다.

## 2. 정규 계산 순서

1. 입력 검증: 병력/자원/레벨 유한한 0 이상, 충성도 0~100, 지원 명령 소유권 검증.
2. 전투 참가자 및 병력 스택을 `commandId` 기준으로 잠근다.
3. 전투 지형과 적용 가능한 명령/성벽/주둔 효과를 스냅샷한다.
4. 공격·방어 전투력을 계산한다.
5. 명령별 결과 코드와 손실률을 계산한다.
6. 소유자·병종별 정수 손실을 결정론적으로 배분한다.
7. 생존 공성 병기의 공성 피해를 계산한다.
8. 허용된 명령에 한해 충성도 피해를 계산한다.
9. ASSAULT만 점령 자격을 판정한다.
10. 약탈과 식량 정산을 계산한다.
11. 귀환·주둔·대기 전이를 만든다.
12. 결과 스냅샷 전체를 원자적으로 적용한다.

## 3. 파라미터 세트 후보

### 3.1 병종 기본값

| Unit | ATK | DEF_INF | DEF_CAV | SPD | CARRY | FOOD |
|---|---:|---:|---:|---:|---:|---:|
| spearman | 35 | 45 | 70 | 6 | 40 | 1 |
| archer | 60 | 35 | 20 | 6 | 25 | 1 |
| cavalry | 95 | 20 | 45 | 14 | 80 | 2 |
| ram | 30 | 20 | 20 | 4 | 0 | 2 |
| catapult | 55 | 10 | 10 | 3 | 0 | 3 |

### 3.2 전투 파라미터

| Parameter | Candidate | Allowed range / rule |
|---|---:|---|
| raidBaseLoss | 0.25 | (0, 1] |
| raidLossCap | 0.65 | (0, 1] |
| raidRatioFloor | 0.40 | > 0 |
| raidAdvantageCap | 2.20 | >= 1 |
| skirmishCap | 0.45 | 0.40–0.50; never above 0.50 |
| assaultLossCap | 0.95 | (0, 1) |
| assaultLossExponent | 3/2 (1.50) | positive rational p/q; candidate p=3, q=2; p,q are versioned balance parameters with bounded positive integers |
| wallDefensePerLevel | 0.04 | >= 0 |
| garrisonArcherDefense | 1.15 | >= 1; applies only to local garrison archers |
| plainsCavalryAttack | 1.12 | > 0 |
| highlandCavalryAttack | 0.88 | > 0 |
| highlandDefense | 1.12 | > 0 |
| forestArcherAttack | 1.10 | > 0 |
| forestSiegeSpeed | 0.88 | > 0 |
| snowDefense | 1.10 | > 0 |
| snowMovement | 0.90 | > 0 |
| assaultLoyaltyBase | 20 | integer 0–100 |
| assaultLoyaltySurvivorBonus | 15 | integer >= 0 |
| buildingLoyaltyDamage | 5 | integer >= 0 |
| loyaltyRecoveryAmount | 1 | integer >= 0 per recovery interval |
| loyaltyRecoveryIntervalHours | 24 | integer > 0 game-hours |
| territoryBuildingLevelCap | 20 | integer >= 1; candidate validation cap |
| reinforceHoldHours | 24 | positive game-hours; maximum temporary defense window if no battle resolves |
| ramWallDivisor | 4 | integer > 0; inherited from CORE SPEC siege formula |
| catapultBuildingDivisor | 5 | integer > 0; inherited from CORE SPEC siege formula |
| raidLootCarryMultiplier | 1.00 | >= 0 |

Siege divisors preserve the CORE SPEC formula shape. C1 uses surviving siege units for damage allocation so destroyed units cannot contribute post-battle damage; this is an explicit clarification to validate with tests.


### 3.3 파라미터 세트 전체 검증

파라미터 세트는 전투가 시작되기 전에 하나의 manifest로 검증한다. 개별 항목이 허용 범위 안에 있더라도 상호 제약을 위반하면 해당 ParameterVersion 전체를 거부한다.

- 모든 Q 값은 canonical 정수이며 NaN/Infinity/음수는 허용하지 않는다. 원본 decimal 표기와 변환 결과 Q를 함께 보존한다.
- raidBaseLossQ ≤ raidLossCapQ, raidRatioFloorQ > 0, raidAdvantageCapQ ≥ Q.
- skirmishCapQ는 400,000–500,000 범위이며 500,000을 초과할 수 없다.
- assaultLossCapQ는 0보다 크고 Q보다 작다. assaultLossExponent p/q는 1–8 범위의 양의 정수이고 gcd(p,q)=1이다.
- garrisonArcherDefenseQ ≥ Q, 모든 terrain modifier Q > 0, raidLootCarryMultiplierQ ≥ 0.
- wallDefensePerLevelQ ≥ 0, ramWallDivisor/catapultBuildingDivisor/territoryBuildingLevelCap/reinforceHoldHours는 양의 정수다.
- loyalty 파라미터는 정수이며 recovery amount는 0–100, recovery interval은 양의 게임 시간이다. loyalty 피해 합계는 결과 적용 시 현재 충성도에서 0으로 clamp한다.
- 모든 병종의 ATK/DEF_INF/DEF_CAV/SPD는 양수, CARRY/FOOD는 0 이상이어야 한다. 상성 행렬은 정규 병종 5×5의 25개 셀을 모두 명시하고 모든 계수는 양수여야 한다.
- wallLevel 및 local building level은 0–territoryBuildingLevelCap 범위다.
- 파라미터 오류는 전투 입력 보정으로 숨기지 않는다. manifest validation 실패 시 해당 BalanceParameterVersion으로 전투를 시작할 수 없다.

## 4. Attack and defense formula

Let `A_i` be attacker count of unit `i`, `D_j` defender count of unit `j`, `A_total = ΣA_i`, `D_total = ΣD_j`.

`targetShare(j) = D_j / D_total` when `D_total > 0`.
`attackerInfantryShare = ΣA_i / A_total` over all non-cavalry units.
`attackerCavalryShare = A_cavalry / A_total`.

`AttackPower = Σ_i [ A_i × ATK_i × Σ_j(targetShare(j) × counter(i,j)) × terrainAttackModifier(i) ]`.

`LocalGarrisonDefense = Σ_j [ localGarrisonCount_j × (attackerInfantryShare × DEF_INF_j + attackerCavalryShare × DEF_CAV_j) ]`.
`FieldSupportDefense = Σ_j [ fieldSupportCount_j × (attackerInfantryShare × DEF_INF_j + attackerCavalryShare × DEF_CAV_j) ]`.
`archerDefenseContribution = attackerInfantryShare × DEF_INF_archer + attackerCavalryShare × DEF_CAV_archer`.
`GarrisonArcherBonus = localGarrisonArcherCount × archerDefenseContribution × (garrisonArcherDefense - 1)`.
`WallBonus = LocalGarrisonDefense × wallLevel × wallDefensePerLevel`.
`DefensePower = (LocalGarrisonDefense + FieldSupportDefense + GarrisonArcherBonus + WallBonus) × terrainDefenseModifier`.

- `counter(i,j)`는 C0 상성표의 공격자 i → 대상 j 값이다. 모든 셀을 명시하며 기본값 누락을 허용하지 않는다.
- `terrainAttackModifier`는 해당 병종에 명시된 효과만 곱한다. 복수 효과의 순서는 파라미터 모듈에서 고정한다.
- `WallBonus`는 지역 주둔군에만 적용한다. 외부 지원군은 성벽 보너스를 받지 않는다.
- `GarrisonArcherBonus`는 실제 지역 주둔 궁수의 DEF 기여분에만 추가한다. 야전군/지원군 전체에 일괄 적용하지 않는다.
- 공격군이 0이면 명령 거부. 방어군이 0이면 `DefensePower=0`으로 두고 명령별 무방비 분기를 사용한다. 가상 방어군은 만들지 않는다.
- `A_total=0`인 비정상 입력은 검증 실패. `D_total=0`은 합법적인 무방비 영지일 수 있다.

## 5. 명령별 결과와 손실률

### 5.1 공통 전투력 비교와 명령별 동률

- AttackPowerQ > DefensePowerQ: 공격 우세.
- AttackPowerQ < DefensePowerQ: 방어 우세.
- 두 Q 값이 정확히 같으면 비교 결과는 equal이다. 동률 후속 처리는 명령별 계약을 따른다.
- ASSAULT/VASSAL_STRIKE의 equal은 draw: 양측 손실 0, 공성·충성도·점령 효과 0, 영지 소유권 유지.
- RAID는 동률이어도 RAID 손실률 공식을 적용한다. 공격자/방어자 손실률은 각각 raidBaseLossQ이며, 공격 우세가 아니므로 약탈량은 0이다.
- SKIRMISH는 동률이어도 양측에 skirmishCapQ / 2 손실률을 적용하고, 유효 교전으로서 부분 공성 효력을 적용한다. 충성도 피해와 점령은 없다.
- 방어력 Q 값이 0인 정상 무방비 대상은 동률이 아니라 unopposed로 처리하며 15.2의 명령별 분기를 따른다.
- 따라서 equal_exchange/even_skirmish/draw는 전투력 비교 결과를 명령별로 구분한 결과 코드다. draw는 ASSAULT/VASSAL_STRIKE에만 사용한다. RAID/SKIRMISH는 동률에서도 명령 고유의 제한 교전을 수행한다.

### 5.2 RAID

`attackerLossRateQ = min(raidLossCapQ, divQ(raidBaseLossQ, max(raidRatioFloorQ, PowerRatioQ)))`.
`defenderLossRateQ = min(raidLossCapQ, mulQ(raidBaseLossQ, min(raidAdvantageCapQ, PowerRatioQ)))`.

- `PowerRatioQ = divQ(AttackPowerQ, DefensePowerQ)`.
- 방어군이 0이면 공격자 손실 0, 방어자 손실 0, 약탈은 가능하다. 이 분기에서는 PowerRatioQ를 계산하지 않는다.
- 공격 전투력이 0인 입력은 거부한다. 공격자가 방어 우세가 아니면 약탈량은 0이다.
- RAID는 성벽/건물/충성도/점령 효과가 없다. 생존 병력과 약탈품은 출발지로 귀환한다.

### 5.3 SKIRMISH

`denominatorQ = AttackPowerQ + DefensePowerQ`.
`attackerLossRateQ = mulQ(skirmishCapQ, divQ(DefensePowerQ, denominatorQ))`.
`defenderLossRateQ = mulQ(skirmishCapQ, divQ(AttackPowerQ, denominatorQ))`.

- `skirmishCap` 후보 기본값 0.45, 허용 범위 0.40–0.50.
- `denominatorQ=0`(양측 전투력 모두 0)이면 명령 거부. 정확히 한쪽만 0이면 다음 분기의 `no_engagement`를 적용한다.
- 정확히 한쪽 전투력만 0이면 결과 코드는 `no_engagement`; 양측 손실·공성·충성도 피해를 모두 0으로 한다. 임의 전멸은 없다.
- 기본 충성도 피해 0, 점령 불가. 단, 유효 교전의 부분 공성은 `siegeEffectivenessQ = skirmishCapQ`로 허용한다. no_engagement면 0이다.

### 5.4 ASSAULT / VASSAL_STRIKE

- 동률이면 `draw` 규칙을 적용한다. 이 동률 무손실 규칙은 RAID/SKIRMISH에는 적용하지 않는다.
- 승리 측 손실률: `min(assaultLossCapQ, powRationalQ(divQ(loserPowerQ, winnerPowerQ), assaultExponentNumerator, assaultExponentDenominator))`; candidate p/q=3/2.
- 패배 측 손실률: 1.0.
- 패배 측 전투 참가 병력은 전멸 처리한다. 승리 측은 위 비율만큼 손실한다.
- `winnerPowerQ=0`은 승리 분기로 진입할 수 없다. `loserPowerQ=0`이면 승리 측 손실률 Q=0.
- VASSAL_STRIKE는 동일 손실률을 사용하지만 실제 손실 수량은 각 소유 세력별 스택으로 배분한다.
- ASSAULT/VASSAL_STRIKE에서 공격 측이 승리한 경우 `siegeEffectivenessQ=Q`; 공격 측이 패배하거나 draw면 0이다.
- VASSAL_STRIKE는 조건 충족 시 충성도 피해를 줄 수 있지만 점령할 수 없다. 점령은 ASSAULT에만 허용한다.

### 5.5 병력 귀환·점유 상태 전이

| Command | After resolution |
|---|---|
| RAID | surviving attackers and cargo return to the recorded origin |
| SKIRMISH | surviving attackers return to the recorded origin |
| ASSAULT | if capture succeeds, surviving attackers enter temporary `occupying` state on the captured territory; otherwise survivors return to origin |
| REINFORCE | surviving support units return to their own source territory after the defense battle resolves or the temporary hold expires |
| VASSAL_STRIKE | each vassal's survivors return to that vassal's recorded source territory |

- `occupying` is not the same as permanent garrison. Occupying forces remain owned by the attacker and contribute as field support in a later defense; they do not receive local wall bonuses.
- A separate explicit `station` action transfers occupying forces into the territory's permanent local garrison. A separate `withdraw` action sends them home.
- A successful ASSAULT that does not reduce loyalty to 0 does not capture; its survivors return rather than occupying the territory.
- A REINFORCE order joins one defense battle. If no battle locks before `reinforceHoldHours` expires, surviving support units begin returning.
- A losing side follows the casualty rule; eliminated units do not return. A draw causes surviving attacking forces to withdraw.
- The return destination is the original source territory ID, not the faction capital. If that source is hostile or inaccessible at return time, use the safe-return rule in §18.

## 6. 정수 손실 배분

전체 병력 수량 `N`, Q 손실률 `rQ`에 대해 `totalLoss = floor(N × rQ / Q)`.

1. 소유자·병종별 스택의 정확 손실량은 `q_k = quantity_k × rQ / Q`의 몫과 나머지로 구한다.
2. 각 `q_k`를 floor한다.
3. `totalLoss - Σfloor(q_k)`만큼 소수 잔여가 큰 스택부터 1씩 추가한다.
4. 잔여 동률은 `factionId` → canonical unit ID → `sourceTerritoryId` → `commandId` → `stackId` 오름차순으로 해소한다. 모든 키는 정규 문자열 비교를 사용한다.
5. 0 이하 수량 스택은 제외한다. 각 손실은 원래 수량을 초과하지 않는다.

이 규칙은 측 전체 손실 수량과 스택별 손실 합계를 일치시킨다. 런타임 구현에서는 부동소수점 오차가 잔여 순서를 바꾸지 않도록 고정 소수점 또는 정확 분수 비교를 사용해야 한다. 이 문서에서 casualty/loss는 전투 편성에서 제거된 수량을 뜻하며, 서사상 사망을 자동 단정하지 않는다. BattleReport와 Chronicle은 기본적으로 `combat_losses`로 기록하고, 사망 여부는 별도 규칙/사건이 명시된 경우에만 표현한다.

## 7. 공성·충성도·점령

### 7.1 성벽 및 건물 피해

- 공성 피해는 일반 ATK/DEF 전투력과 분리한다.
- 명령별 `siegeEffectivenessQ`가 0보다 큰 경우에만 생존 공성 병기의 피해를 적용한다. SKIRMISH는 유효 교전 시 제한 공성, ASSAULT/VASSAL_STRIKE는 공격 측 승리 시 공성을 허용한다.
- `survivingRam = attackerRamCount - allocatedAttackerLosses.ram`; `survivingCatapult = attackerCatapultCount - allocatedAttackerLosses.catapult`.
- `wallDamage = min(currentWall, floor(survivingRam × siegeEffectivenessQ / (Q × currentWall × ramWallDivisor)))` when `currentWall > 0`, otherwise 0.
- `buildingDamage = min(selectedBuildingLevel, floor(survivingCatapult × siegeEffectivenessQ / (Q × selectedBuildingLevel × catapultBuildingDivisor)))` when `selectedBuildingLevel > 0`, otherwise 0.
- `siegeEffectivenessQ`: RAID 0; SKIRMISH의 유효 교전은 `skirmishCapQ`(no_engagement면 0); ASSAULT/VASSAL_STRIKE는 공격 측 승리 시 Q, 그 외 0.
- 공성 병기는 각자의 대상만 피해를 준다. ram은 건물, catapult는 성벽에 피해를 주지 않는다.
- 대상이 0이면 피해 0. 음수 레벨·피해는 검증 오류다.
- 피해 대상 건물 선택 우선순위는 16장의 결정 후보를 따른다.

### 7.2 충성도

- 충성도 범위는 0–100, 결과는 `clamp(currentLoyalty - loyaltyDamage, 0, 100)`.
- RAID/SKIRMISH/REINFORCE의 충성도 피해는 0. SKIRMISH는 기본 비활성 정책을 유지한다.
- ASSAULT/VASSAL_STRIKE에서 공격 측이 승리하고 방어 측 손실률 Q가 Q이면 `baseDrop = assaultLoyaltyBase + floor((Q - attackerLossRateQ) × assaultLoyaltySurvivorBonus / Q)`; `loyaltyDamage = baseDrop + buildingDamage × buildingLoyaltyDamage`.
- 후보 파라미터: `assaultLoyaltyBase=20`, `assaultLoyaltySurvivorBonus=15`, `buildingLoyaltyDamage=5`.
- 충성도 결과는 `max(0, currentLoyalty - loyaltyDamage)`이며 한 전투에서 한 번만 적용한다. VASSAL_STRIKE는 충성도를 낮출 수 있지만 점령은 할 수 없다.

### 7.3 점령

- ASSAULT, 정상 전투 완료, 공격 측 승리, loyalty/resistance 0, 명시적 `captureProtected=false`를 모두 만족해야 점령. 보호 여부가 입력에서 누락되면 명령을 거부한다. ownerFactionId가 null인 영지는 loyalty를 중립 저항도로 해석하고, 점령 성공 시 ownerFactionId를 공격 세력으로 설정한다.
- draw, 패배, no_engagement, 무효 명령은 점령할 수 없다.
- `captureProtected`는 영지/정치 규칙 모듈이 제공하는 명시적 상태다. 전투 엔진은 수도/영지 종류만 보고 보호 여부를 추론하지 않는다.
- 점령 판정과 소유권 변경은 계산 엔진의 부수효과가 아니라 원자적 결과 적용 단계에서 처리한다.
- 영지 귀속 건물·성벽·지역 자원은 영지에 남는다. 세력 공용 자원·유산·세력 공용 건물은 자동 이전하지 않는다.
- 점령 시 기존 주둔군은 19장의 전투 참가·전멸 계약을 따른다. 별도 비전투 예비군은 별도 데이터로 정의되기 전 자동 생성·이전하지 않는다.

## 8. 약탈 배분

- 신규 저장 구조의 faction resource balance는 Q 단위 정수다. ownerFactionId가 존재하면 `lootableResource_k = floor(max(0, resourcesQ[k] - reservedResourcesQ[k]) / Q)`이며 대상은 faction-level wood/stone/iron/food/gold 잔액이다. ownerFactionId가 null인 중립 영지는 lootableResource_k=0이다. 별도 예약/에스크로 필드가 존재하면 예약분을 제외하며, 현행 v3처럼 예약 필드가 없으면 예약량은 0으로 본다. 영지 귀속 자산은 faction-level RAID 약탈 대상에 자동 합산하지 않는다.
1. `carryBaseQ = Σ(survivingUnitCount_i × CARRY_i) × Q`; `carryCapacity = floor(mulQ(carryBaseQ, raidLootCarryMultiplierQ) / Q)`로 최종 정수 내림한다.
2. `totalLoot = min(carryCapacity, Σ lootableResource_k)`. 총 가용 자원이 0이면 `totalLoot=0`으로 종료하며 나눗셈을 하지 않는다.
3. 각 자원은 정수 분수 `numerator_k = totalLoot × lootableResource_k`, `denominator = Σ lootableResource_k`로 몫/나머지를 계산한다. 정확한 정수 나머지를 최대잔여법에 사용한다.
4. floor 후 잔여량을 소수 잔여가 큰 자원부터 1씩 배분한다. 동률은 canonical resource ID 오름차순.
5. 어떤 자원도 가용 보유량을 초과해 약탈할 수 없고 음수 잔액을 만들 수 없다. 약탈한 정수 자원은 `resourcesQ[k]`에서 `loot_k × Q`만큼 차감한다.
6. 공격자가 패배하거나 전투가 성립하지 않으면 약탈량 0. 생존 병력과 화물은 출발지로 귀환한다.

## 9. 행군·식량 기준

- 행군 식량은 실제 경과 게임 시간에 대해서만 부과한다: `foodCostQ = floor(Σ(unitCount_i × FOOD_i × elapsedGameSecondsQ) / 3600)`. 상세 clock/보급 규칙은 18장을 따른다.
- 신규 파병은 출발 시점에 예상 경로의 유지비를 감당할 수 있는지 검증한다. 단, 전체 예상 식량을 선불 차감하지 않는다.
- 이동 중 부족이 예상되면 다음 안전 정지 타일에서 멈추고 `awaiting_supply`로 전이한다.
- 대기 중에도 식량은 경과 시간 기준으로 부과한다. 잔여 식량이 0이면 추가 차감은 0으로 제한하며 병력 사망/전투력 페널티를 자동 중첩하지 않는다.
- 보급 재개 조건은 소유 세력의 식량 공급이 다음 이동 구간의 예상 비용 이상이 되는 시점이다.
- 게임 시간↔tick 변환, 경로 거리, 안전 정지 타일, 경로 재계산은 18장의 계약을 따른다.

## 10. 다세력·증원·명령 원자성

- 전투 잠금 시점에 참가 세력, 병력 스택, 영지 소유자, 충성도, 성벽/건물, 지형, 적용 효과를 snapshot한다.
- 잠금 후 도착한 증원은 현재 전투에서 제외하고 다음 별도 명령/전투로 처리한다.
- 손실과 식량 비용은 병력 소유 세력에 귀속한다. 종주국이 봉신 병력을 소유한 것으로 합산하지 않는다.
- 모든 배치 명령은 명시된 sourceTerritoryId의 실제 가용 주둔군에서 예약/차감한다. 전투 종료 후 생존자는 명령별 §5.5 전이 계약을 따른다. 영구 주둔은 별도 station 명령.
- `commandId` 중복 적용은 결과를 다시 계산하거나 중복 차감하지 않고 이미 확정된 결과를 반환한다.
- 병력·자원·영지·충성도·연대기 중 하나라도 적용 실패 시 전체 결과를 롤백한다.

## 11. 골든 테스트 벡터

아래 수치는 C1 후보 파라미터로 계산한 고정 기준 벡터다. 구현 전 이 표의 결과를 독립 계산기로 재현하고, 코드 구현 후 모든 필드를 exact match 해야 한다.

### Vector G-01 — 상성 가중 공격/방어

| Input | Value |
|---|---:|
| Attacker | spearman 10, archer 5 |
| Defender | spearman 8, cavalry 2 |
| Terrain / wall | plains / 0 |
| AttackPower | 746.5 |
| DefensePower | 400.0 |
| PowerRatio | 1.866250 |

Q expected: AttackPowerQ=746500000, DefensePowerQ=400000000, PowerRatioQ=1866250.

방어 측은 공격군이 전부 보병이므로 창병·기병 모두 DEF_INF를 사용한다. 따라서 `8×45 + 2×20 = 400`이며, 기병 DEF_CAV 45를 적용하지 않는다.

계산: 창병 상성 가중치 `0.8×1.00 + 0.2×1.35 = 1.07`; 궁수 `0.8×1.30 + 0.2×1.00 = 1.24`. 방어는 공격군이 전부 비기병이므로 DEF_INF 사용.

### Vector G-02 — RAID 손실 정수화

| Input | Value |
|---|---:|
| PowerRatio | 1.658888 |
| Attacker loss rate | 0.133958 |
| Defender loss rate | 0.466562 |
| Attacker total loss | 2 |
| Attacker losses | spearman 1, archer 1 |
| Defender total loss | 4 |
| Defender losses | spearman 3, cavalry 1 |

Q expected: attackerLossRateQ=133958, defenderLossRateQ=466562.

### Vector G-03 — SKIRMISH 상한 손실

| Input | Value |
|---|---:|
| skirmishCap | 0.45 |
| Attacker loss rate | 0.156999 |
| Defender loss rate | 0.293000 |
| Attacker total loss | 2 |
| Attacker losses | spearman 1, archer 1 |
| Defender total loss | 2 |
| Defender losses | spearman 2, cavalry 0 |

Q expected: attackerLossRateQ=156999, defenderLossRateQ=293000.

### Vector G-04 — ASSAULT 승리 측 손실

| Input | Value |
|---|---:|
| assaultLossExponent | 1.50 |
| assaultLossCap | 0.95 |
| Winner power | 746.5 |
| Loser power | 400.0 |
| Winner loss rate | 0.392232 |
| Winner total loss | 5 |
| Winner losses | spearman 3, archer 2 |
| Loser losses | all 10 defenders |

Q expected: assaultExponent=3/2, winnerLossRateQ=392232.

### Vector G-05 — ASSAULT 동률

| Input | Value |
|---|---:|
| AttackPower | 500 |
| DefensePower | 500 |
| Result | draw |
| Attacker / defender losses | 0 / 0 |
| Siege / loyalty / capture | 0 / 0 / no |
| Territory owner | unchanged |

### Vector G-06 — 무방비 RAID

| Input | Value |
|---|---:|
| Attacker | spearman 2 |
| Defender | none |
| Result | unopposed |
| Attacker losses | 0 |
| Defender losses | 0 |
| Loot capacity | 80 |
| Available resources | 30 |
| Total loot | 30 |

### Vector G-07 — 약탈 비례 배분

| Input | Value |
|---|---:|
| Available resources | gold 100, food 50, wood 50 |
| Carry capacity | 100 |
| Total loot | 100 |
| Gold / food / wood loot | 50 / 25 / 25 |

### Vector G-08 — 병력 보존

| Input | Value |
|---|---:|
| Initial stack | spearman 10 |
| Loss rate | 0.25 |
| Loss | 2 |
| Survivors | 8 |
| Invariant | 10 = 2 + 8 |

### Vector G-09 — ASSAULT 공성 피해

| Input | Value |
|---|---:|
| survivingRam | 20 |
| currentWall | 5 |
| ramWallDivisor | 4 |
| wallDamage | 1 |
| survivingCatapult | 20 |
| selectedBuildingLevel | 4 |
| catapultBuildingDivisor | 5 |
| buildingDamage | 1 |

### Vector G-10 — ASSAULT 충성도 피해

| Input | Value |
|---|---:|
| attackerLossRate | 0.392232 |
| defenderLossRate | 1.0 |
| assaultLoyaltyBase | 20 |
| assaultLoyaltySurvivorBonus | 15 |
| buildingDamage | 1 |
| buildingLoyaltyDamage | 5 |
| loyaltyDamage | 34 |
| currentLoyalty | 60 |
| nextLoyalty | 26 |
| captured | no |

Q expected: attackerLossRateQ=392232, loyaltyDamage=34.

## 12. 필수 경계·속성 테스트

- 병력 수량 0, 모든 공격 병력 0, 방어 병력 0, 한쪽 전투력 0, 양측 전투력 동률.
- NaN/Infinity/음수/소수 병력/누락된 병종 ID/미등록 지형/충성도 100 초과.
- 성벽 0, 성벽 최대 허용값, 건물 0, 대상 건물 선택 동률, 성벽 보정이 외부 지원군에 적용되지 않는지.
- 병종 스택 하나, 다섯 병종 모두, 여러 소유 세력의 동일 병종 스택.
- 총 손실 0, 총 손실 1, 전멸 손실, 가장 큰 잔여 동률, 총 손실이 모든 스택 합계와 같은지.
- 약탈 가용 자원 0, 운반 능력 0, 단일 자원, 자원 잔여 동률, 총 보유량보다 운반량이 큰 경우.
- FOOD 0 병종, 경과 시간 0, 정확히 식량이 소진되는 틱, 부족 예상, 보급 재개.
- 동일 `commandId` 재적용, 두 전투가 동일 영지를 동시에 잠금 시도, 잠금 후 증원 도착.
- 계산 결과 적용 도중 각 단계에서 강제 실패를 주입해 전부 롤백되는지 확인.

## 13. C1 미결정 목록 및 통과 조건

기존 초안에서 미결로 분류했던 주제는 15–28장에서 계산·데이터·통합 후보를 제안했다. 다만 제안값은 사용자 승인 전의 설계 후보이며, C1 통과로 간주하지 않는다.

- 고정소수점 Q=1,000,000 및 결정론적 정수 제곱근: 15장.
- 공성 0레벨 경계와 건물 대상 선택: 16장.
- 충성도 회복 및 신규 영지 초기값: 17장.
- 게임 시간·경로·식량·안전 정지·재개: 18장.
- 점령 시 방어 주둔군 처리와 다세력 소유권: 19장.
- 동일 tick/동일 영지 명령 잠금 순서: 20장.
- 현행 worldGen의 8개 지형 전체 매핑: 21장.
- 추가 골든 벡터 및 불변식: 22장.
- 세이브 마이그레이션 및 단일 resolver 통합 계약: 24–25장.

C1 승인 상태:
- 2026-12-13 사용자 승인으로 C1 v0.4를 구현 기준으로 채택했다. 이 승인은 별도의 런타임 구현 승인을 포함한다.
- 승인된 설계와 구현 검증 완료는 구분한다. G-01~G-20 exact-match, 경계/속성/통합 테스트, 버전/마이그레이션 검증은 구현 과정에서 완료해야 한다.
- G-01~G-04의 초기 기대값은 공격군의 보병/기병 비중에 따른 방어 스탯 선택을 잘못 적용해 과대 산정되었다. 공격군이 전부 보병인 벡터에서는 수비 창병·기병 모두 DEF_INF를 적용한다. 기대값을 독립 재계산하고 `scripts/combat-v2-tests.mjs`에 공격력·방어력·전투력비·손실률에 따른 병종별 손실 exact-match를 추가했다. CI 실행 결과 확인 전에는 통과로 간주하지 않는다.
- 실제 v3 세이브 변환은 별도 dry-run/미리보기와 G3 승인 이후에만 수행한다. production 배포는 G4 별도 승인 이후에만 수행한다.

## 14. 구현 단계

1. 승인된 C1 v0.4를 기준으로 I0–I8 구현 계획을 진행한다.
2. G-01~G-20을 TypeScript exact-match 테스트로 옮기고, 수식/표/expected 값이 충돌하는 벡터는 격리한다.
3. 모든 명령 분기·경계·속성·통합 테스트를 통과시킨다.
4. G3 마이그레이션 승인과 G4 production 승인 게이트를 별도로 유지한다.

---

## 15. C1 결정 제안 — 계산 정밀도와 결정론

### 15.1 정수 고정소수점 계약

C1 구현 기준은 IEEE-754 부동소수점 비교가 아니라 **고정소수점 정수(Q=1,000,000)와 정수 중간 연산**으로 고정한다.

- 모든 능력치·계수·전투력은 Q 단위 정수로 변환해 보관한다. 예: 1.12 → 1,120,000.
- 곱셈은 `mulQ(a,b)=floor(a×b/Q)`, 나눗셈은 `divQ(a,b)=floor(a×Q/b)`로 정의한다. 분모 0은 호출하지 않고 명시된 분기에서 처리한다.
- 합산은 정수 합산으로 한다. 공격력 항목별 계산 순서는 병종 ID 오름차순, 대상 병종 ID 오름차순으로 고정한다.
- 정수 중간값의 오버플로를 피하기 위해 구현 언어에서는 64비트 이상 정수 또는 BigInt를 사용한다. JavaScript Number의 안전 정수 범위를 넘는 중간값은 허용하지 않는다.
- 비율의 비교·동률 판정은 표시용 소수 문자열이 아닌 Q 정수값으로 한다. UI에 표시할 때만 소수로 변환한다.
- 유리수 거듭제곱은 `powIntegerQ(xQ,p)`를 `result=Q`에서 시작해 p회 `mulQ(result,xQ)`를 반복해 계산한다. `powRationalQ(xQ,p,q)=floorRoot_q(powIntegerQ(xQ,p) × Q^(q-1))`이며 `floorRoot_q`는 BigInt 기반 정수 q제곱근(floor integer nth-root)이다. 지수 3/2의 경우 `ratio2=mulQ(xQ,xQ)`, `ratio3=mulQ(ratio2,xQ)`, `pow15Q=isqrt(ratio3×Q)`와 같다. p와 q는 1–8의 양의 정수이며 gcd(p,q)=1로 기약 정규화해 저장한다. 플랫폼별 Math.pow/Math.sqrt 결과에 의존하지 않는다.
- 손실률과 피해량은 계산 단계마다 Q 단위로 내림한다. 병력/자원 최종 수량은 6장의 최대잔여법으로 정수화한다. 최소 1 손실 같은 암묵적 보정은 금지한다.
- CombatRulesetVersion은 Q 스케일, 중간 연산 순서, `bigint-floor-nth-root-bisect-v1` 알고리즘 ID를 고정한다. 이 계산 계약을 바꾸면 CombatRulesetVersion을 올린다. BalanceParameterVersion에는 공격/방어/손실 계수와 유리수 지수 p/q 등 수치만 기록한다.

### 15.2 전투력 및 무방비 분기

- 방어 병력이 0이면 대상 조성 비율을 계산하지 않는다. 결과는 `unopposed`로 분기하며 DefensePower=0, PowerRatio는 `null`로 기록한다. 표시용 공격력은 상성 중립값 1.0으로 `Σ(A_i × ATK_i × terrainAttackModifier(i))`를 계산하되, 이 값으로 손실률이나 우세비를 계산하지 않는다.
- RAID는 공격군이 유효하면 무방비 약탈을 허용한다. 손실은 0이며 약탈은 생존 병력 적재량으로 제한한다.
- ASSAULT/VASSAL_STRIKE는 무방비여도 공격 승리로 기록한다. 공격자 손실률 Q=0, 방어자 손실률 Q=Q(방어 병력 수량은 0), siegeEffectivenessQ=Q로 처리하고 충성도·점령 조건은 별도 검증한다. 충성도 0이 아닌 영지는 무방비라는 이유만으로 즉시 소유권을 바꾸지 않는다.
- SKIRMISH는 한쪽 전투력이 0이면 `no_engagement`이며 손실·공성·충성도 피해를 모두 0으로 한다.
- REINFORCE는 적대 전투가 아니라 배치 명령이므로 PowerRatio 계산 대상이 아니다.
- 모든 공격 명령은 공격자 병력이 1개체 이상 있어야 한다. 공격자 병력 0은 명령 거부이며, SKIRMISH의 정확히 한쪽 전투력 0 분기는 방어 측 0인 유효한 입력에 적용한다. 모든 전투 입력은 정수의 0 이상 병력, 유효 병종 ID, 유효 지형, 유효한 소유자, 유한한 Q 파라미터여야 한다. 소수 병력, NaN, Infinity, 음수, 미등록 ID는 계산 전 거부한다.

## 16. 공성·건물 선택 확정 제안

- 공성 피해는 RAID=0, SKIRMISH의 유효 교전은 skirmishCap 비율, ASSAULT/VASSAL_STRIKE는 공격 측 승리 시 1, 그 외 0으로 계산한다. no_engagement/draw/공격 패배는 0이다.
- 생존 공성 병력은 일반 전투 손실을 먼저 정수 배분한 후의 수량이다.
- 성벽 레벨이 0이면 wallDamage=0이며 나눗셈 자체를 하지 않는다. 양수 레벨에서는 기존 식을 사용하고 결과는 현재 레벨을 초과하지 않는다.
- 투석기 대상 건물은 해당 영지에 귀속된 레벨 1 이상의 건물 중 **현재 레벨이 가장 높은 건물 하나**로 한다. 레벨 동률은 canonical building ID 사전순 오름차순으로 해소한다. 대상 건물이 없으면 buildingDamage=0.
- 공격 명령에 유효한 명시적 targetBuildingId가 제공되면 해당 건물이 영지 소속이고 공격 가능한 건물인지 검증한 뒤 그 대상을 우선한다. 유효하지 않은 명시 대상은 다른 건물로 조용히 대체하지 않고 명령 거부한다.
- 성벽은 건물 선택 목록에서 제외한다. ram은 성벽만, catapult는 선택된 건물 하나만 공격한다.
- SKIRMISH 부분 공성은 허용하되 점령·충성도 감소는 발생하지 않는다. VASSAL_STRIKE 공성 피해는 C0 계약상 ASSAULT와 같은 공격 승리 조건을 만족할 때만 허용한다.
- 지역 건물 데이터가 없는 구 세이브에는 가상 건물/성벽 레벨을 생성하지 않는다.

## 17. 충성도 및 초기 영지 생성 제안

### 17.1 충성도 회복

- 충성도 범위는 0–100이며 점령/전투 피해는 해당 전투 결과 적용에서 한 번만 반영한다.
- 평화 상태의 소유 영지는 게임 시간 24시간마다 충성도 1을 회복한다. 100을 초과하지 않는다.
- 회복은 영지가 현재 소유 세력에 속하고, 점령 직후 보호/정산 상태가 아니며, 해당 영지에서 적대 명령 또는 포위가 진행 중이지 않을 때만 적용한다.
- RAID/SKIRMISH/REINFORCE는 충성도를 바꾸지 않는다. VASSAL_STRIKE는 전투 승리 시 ASSAULT와 같은 피해식을 적용할 수 있으나 점령할 수 없다.
- 회복량과 회복 간격은 밸런스 파라미터다. 영지별 `loyaltyRecoveryProgressSecondsQ`는 평화/소유/비포위 조건을 만족하는 시간만 누적하고, 조건이 깨지면 누적을 일시 정지한다. 충성도가 100이면 진행값을 0으로 유지한다. 24시간에 도달하면 회복량 1을 적용하고 interval을 차감한다. 회복이 전투 결과와 같은 tick에 적용되는 순서는 **전투 결과 적용 후 회복 tick**으로 고정해 한 tick에서 피해와 회복이 상쇄되지 않게 한다.

### 17.2 신규 월드 초기값 후보

아래는 규칙의 기본값이 아니라 **월드 생성 파라미터 후보**다. 실제 생성 설정은 모든 영지 유형의 loyalty, 병종별 garrison, wallLevel, local buildings, captureProtected를 명시해야 하며, 일부 유형/필드가 누락되면 월드 생성을 실패시킨다. 누락값을 0이나 임의 기본값으로 대체하지 않는다.

| Territory kind | Initial loyalty candidate | Initial garrison candidate | Initial wallLevel / local buildings candidate | captureProtected candidate |
|---|---:|---|---|---|
| capital | 100 | spearman 100, archer 40 | wallLevel 2; barracks 1 | false |
| city | 80 | spearman 40, archer 20 | wallLevel 1; farm 1 | false |
| village | 60 | none | wallLevel 0; farm 1 | false |
| ruin | 0 | none | wallLevel 0; none | false |

- 신규 생성 표의 captureProtected=false는 생성 시 기본 후보일 뿐 영구 불가침을 뜻하지 않는다. 정치/시나리오 규칙이 보호 상태를 부여하려면 전투 명령 입력에 captureProtected=true와 명시적 reason/source를 함께 제공해야 한다. 보호 사유 누락은 명령 거부다.

- 후보 수량/레벨은 BalanceParameterVersion에 속한다. 지도 크기·영지 수·세력 수에 따라 보정하려면 별도 결정론적 생성 계수를 명시한다. wallLevel은 별도 방어 필드이며 localBuildings 목록에 중복 저장하지 않는다. 나머지 건물은 영지 귀속 자산이며 faction-level 건물 풀에서 복사하지 않는다.
- 중립 영지의 초기 loyalty는 해당 영지의 기본 거주/저항도이지 특정 세력의 충성도가 아니다. ownerFactionId가 null인 영지도 ASSAULT의 저항도 감소/점령 조건에 사용할 수 있다. 초기 중립 village에는 주둔군을 생성하지 않는다. 향후 중립 주둔군을 추가하려면 별도 neutral owner identity와 유지비 계약을 먼저 정의한다.
- 기존 v3 세이브에는 이 표를 소급 적용하지 않는다. 기존 세이브의 영지별 충성도·주둔군은 데이터가 없으므로 미정 상태로 보존하고, 마이그레이션 승인이 별도로 필요하다.

## 18. 식량·행군 시간 계약

- 신규 규칙의 게임 시계는 `elapsedGameSecondsQ`(Q=1,000,000 게임 초)로 보존한다. 게임 1시간은 정확히 `3600 × Q`다. 실시간 delta는 `realDeltaSecondsQ`와 `gameSpeedQ`로 정규화하고 `elapsedGameSecondsQ += mulQ(realDeltaSecondsQ, gameSpeedQ)`로 누적한다. 현재 런타임의 `dtSeconds × gameSpeed` 의미를 유지하되 소수 초를 잃지 않는다.
- 경로 거리는 현재 결정론적 타일 경로의 인접 간선 수(`pathTileKeys.length - 1`)로 정의한다. 현재 경로 탐색은 직교 인접 타일 경로이므로 대각선 거리나 유클리드 거리를 사용하지 않는다.
- 행군 속도는 편성 병종 중 가장 느린 SPD를 기준으로 한다. 지형·날씨·유산 보정은 명시된 modifier pipeline에서 각 효과를 한 번만 적용한다. `effectiveSPDQ`가 확정되면 간선 이동 시간은 `edgeTravelTimeSecondsQ = divQ(3600 × Q, effectiveSPDQ)`이고 전체 경로 시간은 `pathEdgeCount × edgeTravelTimeSecondsQ`다.
- FOOD는 병력 1명당 게임 시간 1시간 유지비이며 주둔·행군·지원·점유·귀환 등 모든 상태의 병력에 적용한다. 비용은 병력 소유 세력이 부담한다. `foodCostQ = floor(Σ(unitCount_i × FOOD_i × elapsedGameSecondsQ) / 3600)`으로 계산하고 faction food balance Q에서 차감한다. 자원 잔액은 Q 단위 정수로 보존하며 표시 시에만 decimal로 변환한다.
- 출발 시 예상 경로 전체 식량을 선불 차감하지 않는다. 다만 현재 보유 식량으로 다음 안전 정지 지점까지 유지할 수 없으면 신규 파병을 거부한다.
- 경로상의 안전 정지 지점은 병력이 소유/동맹 세력의 보급이 가능한 타일 중 현재 위치에서 도달 가능한 가장 먼 타일로 한다. 그런 타일이 없다면 현재 위치에서 멈춘다. 정지 시 march 상태는 `awaiting_supply`이며 현재 타일을 기록한다.
- 보급 대기 중에는 실제 경과 시간에 대한 FOOD를 동일하게 부과한다. 잔액이 부족하면 보유 food Q까지만 차감하고 음수 잔액/food debt를 만들지 않는다. 식량 부족은 자동 사망/전투력 페널티로 이어지지 않는다.
- 이동 재개 조건은 다음 경로 구간(다음 안전 보급 지점까지)의 예상 FOOD를 소유 세력이 보유했을 때다. 보급량이 충분해진 시점부터 다음 tick에 재개하며, 경로/소유권이 바뀌었다면 경로를 다시 계산한다.
- 귀환 원점 영지가 적대 세력 소유로 바뀌었거나 경로가 끊겼다면 원래 경로상의 가장 가까운 friendly supply node를 목적지로 재선택한다. 거리 동률은 territoryId 오름차순이다. 안전한 목적지가 없으면 현재 안전 타일에서 awaiting_supply로 대기하며 병력/화물을 삭제하지 않는다.
- 이동·귀환·대기·occupying 상태 중에도 FOOD를 부과한다. 주둔군/정착 상태의 병력도 동일한 시간 단위로 FOOD를 소비한다. 전투 중에는 전투 시작부터 결과 적용까지 실제 경과 게임 시간만 부과하며, 전투 시간은 별도 시뮬레이션 시간이므로 임의의 고정 추가 비용을 만들지 않는다.
- 현행 v3 MarchState에는 `awaiting_supply` 상태/누적 소수 식량/안전 정지 위치를 표현할 필드가 없다. 따라서 위 계약은 신규 Combat/March Schema 설계 요구사항이며 현행 런타임에 소급 적용하지 않는다.

## 19. 점령·주둔군·다세력 정산

- ASSAULT 공격 승리 시 방어 측에 속한 모든 지역 주둔군은 해당 전투의 방어 참가 스냅샷에 포함된다. C1 전면전 규칙에서 패배 측 참가 병력은 전멸하므로 점령 후 남는 방어 주둔군은 0이다.
- 전투에 참가하지 않는 별도 예비군/비전투 인구를 추가하려면 주둔군과 다른 명시적 데이터 유형으로 정의해야 한다. 이를 암묵적으로 생존 주둔군으로 간주하지 않는다.
- 공격 측 승리 후 지역 건물·성벽·지역 자원은 피해 적용 후 영지에 남고 ownerFactionId만 변경한다. 세력 공용 자원·공용 건물·유산은 이전하지 않는다.
- VASSAL_STRIKE는 loyalty damage를 적용할 수 있지만 소유권 변경/점령은 절대 발생하지 않는다.
- 봉신 병력의 손실·식량·귀환 책임은 해당 봉신 소유자에게 귀속한다. 종주국은 파병 의사결정만 요청하며 병력 소유권을 취득하지 않는다.
- 모든 참가 스택은 `factionId + unitId + sourceTerritoryId + commandId`로 식별한다. 같은 병종이 여러 세력/출발지에서 왔더라도 먼저 합쳐 소유자를 잃지 않는다.

## 20. 동시성·결정적 처리 순서

- 게임 tick 종료 시 도착한 전투 명령을 큐에 모은 뒤 다음 키의 오름차순으로 처리한다: `arrivalGameSecondQ`, `territoryId`, `commandId`.
- 동일 영지에 대한 첫 명령이 전투 snapshot lock을 획득한다. 같은 영지의 나머지 명령은 해당 lock이 해제된 뒤 처리하며, 앞선 결과가 반영된 최신 상태를 기준으로 유효성·소유권·병력을 다시 검증한다.
- 잠금 이후 도착한 증원은 이미 잠긴 전투 snapshot에 추가하지 않는다. 해당 명령은 다음 처리 슬롯에서 별도 전투/지원으로 검증한다.
- 같은 commandId는 한 번만 결과를 확정한다. 재요청은 저장된 확정 결과를 반환하며 병력/자원/연대기 효과를 중복 적용하지 않는다.
- 서로 다른 영지가 같은 병력 스택을 동시에 예약할 수 없다. 먼저 정렬 순서상 예약한 명령이 해당 수량을 잠그고, 후속 명령은 가용 병력이 부족하면 거부한다.
- 결과 적용은 전투 ID 단위 원자적 트랜잭션이다. 병력, 자원, 영지 소유권, 건물/성벽, 충성도, 행군 상태, Chronicle 중 하나라도 적용 실패 시 전부 롤백한다.
- 전투 결과 자체에는 난수를 사용하지 않는다. 봉신 파병 참여 선택처럼 명시적으로 난수가 필요한 결정만 버전 고정 PRNG를 사용할 수 있다. 알고리즘은 `FNV-1a-64 + SplitMix64-v1`로 고정한다. FNV-1a 초기값은 `14695981039346656037`, prime은 `1099511628211`이며 각 byte마다 XOR 후 prime 곱을 modulo 2^64로 수행한다. SplitMix64는 state에 `0x9E3779B97F4A7C15`를 더한 뒤 표준 xor-shift/multiply 단계(`0xBF58476D1CE4E5B9`, `0x94D049BB133111EB`)를 적용한다. seed 구성은 worldSeed/gameTick/orderId/vassalFactionId/decisionKind를 각 UTF-8 byte length prefix와 payload로 정규 직렬화한다. 64-bit overflow는 modulo 2^64로 정의하고 확률 threshold는 Q 정수 비교로 적용한다. 참여 확률/정책은 봉신 governance 모듈이 명시적으로 제공하며 전투 resolver가 임의 기본값을 만들지 않는다. 같은 입력은 같은 참여 결과를 반환해야 한다.

## 21. 지형 매핑 검증 기준

현행 `worldGen.ts`의 지형 생성 풀을 기준으로 매핑 누락 여부를 검증한다.

| World terrain | Climate pool | Combat terrain | Status |
|---|---|---|---|
| snowfield | north | snow | mapped |
| tundra | north | snow | mapped |
| coast | south | plains | land battle only |
| jungle | south | forest | provisional |
| forest | west | forest | mapped |
| highland | west | highland | mapped |
| desert | east | plains | neutral provisional |
| volcanic | east | highland | provisional |

- 위 8개 값은 현재 월드 생성 코드의 전체 지형 ID 집합과 일치한다. 미등록 값은 plains로 대체하지 않고 검증 오류로 처리한다.
- coast는 육상 전투에서만 plains로 본다. 해전/상륙전이 추가되면 별도 ruleset 확장이 필요하다.
- jungle/desert/volcanic은 현행 월드 생성만으로 전투 효과가 확정되지 않으므로 위 매핑은 초기 후보이며, 각 매핑은 지형 효과가 중복 적용되지 않는지 골든 테스트로 고정한다.

## 22. 확장 골든 벡터 및 불변식

### G-11 — 고정소수점 경계
- Q=1,000,000, 1.12→1,120,000, 0.88→880,000. G-01 expected: AttackPowerQ=746500000, DefensePowerQ=450000000, PowerRatioQ=1658888.
- 동일한 입력/파라미터 버전은 브라우저·서버·재생 환경에서 같은 Q 전투력과 결과 코드를 반환해야 한다.
- 표시용 decimal rounding은 승패/손실/점령 판정에 영향을 주지 않는다.

### G-12 — 0레벨 공성
- currentWall=0이면 wallDamage=0.
- selectedBuildingLevel=0 또는 유효 대상 건물 없음이면 buildingDamage=0.
- 어떤 경우에도 0으로 나누지 않는다.

### G-13 — 건물 대상 동률
- 영지 건물 A(level 3), B(level 5), C(level 5)일 때 B/C 중 canonical building ID 사전순 선행 항목 하나만 선택한다.
- 같은 입력의 반복 계산은 항상 동일 대상을 반환한다.

### G-14 — 방어 보정 범위
- local garrison defense=100, field support defense=100, wallLevel=5, wallDefensePerLevel=0.04이면 WallBonus=20.
- 벽 보정은 field support 100에 적용되지 않는다. DefensePower(지형 보정 전)는 220이다(궁수 보정 제외).

### G-15 — 행군 시간
- 경로 간선 6개, 최저 SPD=3 tiles/game-hour이면 이동 시간은 2 game-hours=7,200 game-seconds.
- 게임 속도 5x에서 현실 시간 1,440초가 경과하면 같은 게임 시간만큼 이동한다.
- 경로 거리는 타일 수가 아니라 인접 간선 수다.

### G-16 — 충성도 회복
- 평화 상태 충성도 99, 24 game-hours 경과 → 100.
- 충성도 50, 12 game-hours 경과 → 50(회복 주기 미완료).
- 포위 중 또는 적대 명령 진행 중에는 회복 0.

### G-17 — 점령 주둔군
- ASSAULT 공격 승리 시 방어 측 지역 주둔군이 방어 참가 스냅샷에 전부 포함되면 패배 측 전멸 처리 후 잔여 방어 주둔군 0.
- 별도 예비군 데이터가 존재하면 지역 주둔군 손실과 혼합하지 않고 별도 정책으로 처리한다.

### G-18 — 같은 tick 명령 순서
- 동일 arrivalGameSecondQ/territoryId의 공격 commandId가 `cmd-a`, `cmd-b`이면 항상 cmd-a를 먼저 잠근다.
- cmd-a 결과 적용 후 cmd-b의 병력·소유권 검증은 갱신된 상태에서 수행한다.
- 같은 시각의 지원 도착은 공격 명령 잠금 단계보다 먼저 반영한다(27.6).
- 처리 순서가 배열 입력 순서나 브라우저 실행 순서에 좌우되면 실패다.

### G-19 — 동률 RAID 제한 교전
- 공격군: 창병 9, AttackPower=9×35=315. 방어군: 창병 7, DefensePower=7×45=315.
- PowerRatioQ=1,000,000. 양측 RAID 손실률은 250,000.
- 공격자 손실 2, 방어자 손실 1. 공격 우세가 아니므로 약탈 0. 공성/충성도/점령 효과 0.

### G-20 — 동률 SKIRMISH 제한 교전 및 부분 공성
- 공격군: 공성추 100, AttackPower=100×30×0.60=1,800. 방어군: 공성추 90, DefensePower=90×20=1,800.
- skirmishCapQ=450,000이므로 양측 손실률은 225,000. 공격자 손실 22/생존 78, 방어자 손실 20/생존 70.
- 공격 측 성벽 5, ramWallDivisor=4, siegeEffectivenessQ=450,000이면 wallDamage=floor(78×0.45/(5×4))=1.
- 건물 피해/충성도 피해/점령은 0.

필수 속성:
- 병력: initial = losses + survivors + explicitlyDisbanded; 어떠한 전투도 병력을 생성하지 않는다.
- 자원: initial + production + lootReceived - upkeep - lootLost = final; 음수 자원 금지.
- 소유권: 한 영지는 한 시점에 최대 한 소유자만 갖는다.
- 명령 멱등성: 동일 commandId의 반복 적용은 상태 해시를 바꾸지 않는다.
- 결정성: 같은 RulesetVersion/BalanceParameterVersion/input snapshot이면 결과 DTO의 canonical serialization이 byte-for-byte 같다.
- 원자성: 결과 적용 실패 주입 시 어떤 부분 상태도 외부에 노출되지 않는다.

## 23. C1 승인 상태와 남은 검증 경계

C1 v0.4는 2026-12-13 사용자 명시 승인으로 전투 런타임 구현의 기준 설계로 채택되었다. 승인은 I0–I8의 단계별 구현 착수를 허용하지만, 아래의 개별 검증/출시 게이트를 생략하지 않는다.

1. G-01~G-04는 §3.1의 DEF_INF 표와 §4/§27.3 방어력 식을 그대로 계산한 결과(DefensePower 400)와 G-01 expected(450)가 충돌한다. G-02~G-04도 450을 전제로 하므로 해당 벡터는 수식/기대값이 합의되기 전까지 exact-match 승인에서 제외한다. 구현은 표와 식을 따르며 expected를 맞추기 위해 규칙을 임의 변경하지 않는다.
2. G-05~G-20의 나머지 벡터는 구현 언어의 exact-match 테스트와 경계/속성 테스트를 통해 각각 검증한다. 독립 재계산 기록과 런타임 통과 여부를 구분한다.
3. heavy_cavalry→cavalry, legacy siege_engine 보존, 신규 영지별 배치, loyalty/garrison 초기화의 저장 적용은 I7/G3 migration 승인 전 실제 저장 데이터에 적용하지 않는다.
4. 신규 territory-local building/garrison/loyalty, awaiting_supply, march lifecycle은 I5–I7에서 구현하되 현행 GameState v3와 기존 세이브를 병행 보존한다.
5. UI/AI/Chronicle/replay/save 소비자 전환은 I6에서 수행하며, I8 전체 자동·수동 QA 및 G4 사용자 출시 승인 전 production에 배포하지 않는다.

따라서 현재 상태는 **C1 v0.4 승인 완료 / 런타임 검증 진행 중**이다. C0 U1–U15 기준은 유지하며, C1 수치값은 BalanceParameterVersion으로만 조정한다.

## 24. 기존 세이브 호환·마이그레이션 설계 후보

### 24.1 버전 분리

- `CombatRulesetVersion`: 전투 법칙, 명령 의미, 산식 순서, 결과 판정 의미가 바뀔 때 증가한다.
- `BalanceParameterVersion`: 병종 능력치, 계수, 충성도 회복량, 초기 loyalty/garrison/local building 수량 등 규칙 의미를 바꾸지 않는 수치 조정에 증가한다.
- `SaveSchemaVersion`: 저장 구조/필드/직렬화 형식이 바뀔 때 증가한다.
- `WorldGenerationVersion`: 지형/영지 생성 알고리즘, 배치 구조, 생성되는 terrain ID 집합이 바뀔 때 증가한다. 숫자형 초기 loyalty/garrison/building 값만 바뀌면 BalanceParameterVersion만 올린다. terrain ID 변경으로 전투 지형 매핑이 달라지면 CombatRulesetVersion도 함께 올린다.
- 세 버전은 서로 대체하지 않는다. 세이브는 자신이 생성된 네 버전을 기록해야 한다.

### 24.2 v3 → 신규 스키마 전환 원칙

- 원본 v3 save payload를 변경하지 않고 백업/복구 가능하게 보존한다.
- 기존 faction-level `units`는 territory-local garrison으로 자동 분배하지 않는다. 기존 데이터에는 병력의 영지별 출발지/주둔 위치 정보가 없으므로 분배는 정보 조작이다. 기존 decimal resource balance는 원본 v3 payload의 raw JSON 숫자 토큰(소수점 및 exponent 표기 포함)을 lossless decimal parser로 십진수 유리수에 직접 파싱해 `roundHalfEven(value × Q)`로 Q 잔액으로 변환한다. JS Number/IEEE-754를 거친 값은 사용하지 않는다. `roundHalfEven(n/d)`는 몫 q와 나머지 r에 대해 2r<d이면 q, 2r>d이면 q+1, 2r=d이면 q가 짝수일 때 q, 홀수일 때 q+1을 반환한다. 음수/비유한/파싱 불가 자원 값은 자동 보정하지 않고 migration을 실패시킨다. 변환 residual과 원본 decimal token을 migration report에 기록하고, 원본 v3 payload는 그대로 보존한다.
- 기존 faction-level spearman/archer 수량은 legacy reserve로 보존하고, 신규 전투에 편입하려면 플레이어가 명시적으로 영지에 배치하는 변환 단계를 거친다.
- `heavy_cavalry → cavalry`는 1:1 수량 보존을 초기 변환 후보로 제안한다. 이 변환이 승인되기 전에는 heavy_cavalry도 legacy reserve로 보존하고 신규 전투 편성에 넣지 않는다. 단, 신규 ATK/DEF/SPD/FOOD는 새 파라미터를 사용하므로 전투력/유지비가 달라질 수 있음을 변환 미리보기에서 표시한다. 사용자 승인 전 자동 변환 금지.
- `siege_engine`은 ram/catapult로 나누지 않고 legacy reserve에 원 수량 그대로 보존한다. 신규 전투 투입 불가 상태를 명시한다.
- 기존 faction-level buildings는 territory-local buildings로 자동 분배하지 않는다. 플레이어/게임 규칙이 정한 별도 귀속 절차 전까지 legacy faction building pool로 보존한다.
- 기존 save에 loyalty/garrison/captureProtected가 없으면 임의로 채우지 않는다. 새로 생성하는 월드에만 17장의 생성 설정을 적용한다.
- 마이그레이션은 dry-run → 결과 미리보기 → 전체 검증 → 원자적 commit 순서다. 실패하면 원본 v3를 그대로 유지한다.
- 같은 save와 같은 migration version을 재적용해도 결과가 달라지지 않는 멱등성을 보장한다. 원본 payload hash와 migration ID를 기록한다.

### 24.3 신규 스키마 필드 요구사항

아래는 필드 의미의 설계 요구사항이다. Combat V2 도메인 DTO는 I1에서 구현되었으며, 현행 GameState v3의 저장 스키마 전환은 I7/G3 검증 및 별도 승인 이후에만 수행한다.

| Domain | Required data |
|---|---|
| Save metadata | schemaVersion, combatRulesetVersion, balanceParameterVersion, worldGenerationVersion, elapsedGameSecondsQ |
| Faction resources | resourceBalanceQ by resource ID; reservedResourceQ if a reservation system exists; economy adapter owns production deltas |
| Territory combat | loyalty, loyaltyRecoveryProgressSecondsQ, local garrison stacks, local buildings, wall level, explicit captureProtected + reason/source, occupation state |
| Unit stack | stackId, ownerFactionId, unitId, quantity, currentLocation, sourceTerritoryId, state (garrison/marching/occupying/reserved/returning/disbanded) |
| March | origin, destination, path, current tile, movement remainder, supply state, fractional FOOD remainder, occupying/withdraw transition |
| Command | commandId, owner, type, target, created/arrival game time Q, status |
| Battle lock | battleId, territoryId, participant snapshot, locked state hash, ruleset/parameter versions |
| Battle result | immutable input snapshot reference, result DTO, force/resource/territory deltas, applied flag |
| Idempotency | commandId/battleId unique key and canonical result hash |
| Chronicle | result DTO reference and immutable participant/territory names at resolution |

- UnitStack quantity, loyalty, building level은 음수가 아닌 safe integer로 저장한다. Q 정수(자원 잔액·게임 시각·전투력·비율·FOOD remainder)는 canonical base-10 integer string으로 직렬화하고 BigInt로 읽는다. 문자열은 부호 없는 정수, 선행 0 금지(값 0만 `0`)로 정규화한다. JSON Number의 안전 정수 범위를 넘는 Q 값은 Number로 직렬화하지 않는다. 한 UnitStack은 한 시점에 하나의 location/state만 가진다.
- 같은 stack을 두 명령이 동시에 예약하지 못하도록 stack reservation ID가 필요하다.
- 전투 보고서와 replay는 현재 세이브 상태를 다시 계산하지 않고 확정된 snapshot/result를 참조한다.

## 25. 단일 전투 엔진과 시스템 통합 계약

### 25.1 Pure resolver 경계

정규 진입점은 개념적으로 `resolveCombat(inputSnapshot, ruleset, parameters) -> CombatResult` 하나다.

- 입력은 불변 snapshot, command, participant stacks, territory state, terrain, ruleset version, balance parameter version이다.
- resolver는 네트워크·UI·저장소·전역 시간·난수·외부 상태에 접근하지 않는다.
- resolver는 입력을 수정하지 않고 완전한 결과 DTO만 반환한다.
- resolver 내부에서 자원/병력/소유권을 직접 차감하지 않는다.
- 결과 적용기는 DTO를 한 번만 받아 전체 상태 변경을 원자적으로 적용한다.

### 25.2 결과 DTO 필수 필드

- identity: battleId, initiatingCommandId, participantCommandIds(sorted), rulesetVersion, balanceParameterVersion. 한 command는 한 territory battle만 시작하며 기본 `battleId=initiatingCommandId`다.
- outcome: resultCode(attacker_win, defender_win, equal_exchange, even_skirmish, draw, unopposed, no_engagement, rejected), winnerFactionId/null, command-specific result semantics. REINFORCE는 reinforce_accepted/reinforce_rejected/reinforce_expired command result를 사용한다.
- snapshot: territory snapshot, participant owners, unit stacks, terrain, applied modifiers.
- power: attackPowerQ, defensePowerQ, powerRatioQ/null.
- casualties: ownerFactionId/unitId별 initial/loss/survivor 정수 수량.
- siege/loyalty: wallDamage, selectedBuildingId, buildingDamage, loyaltyBefore/loyaltyDamage/loyaltyAfter.
- loot/upkeep: resource별 정수 delta, carry capacity, FOOD delta.
- movement: return/station/awaiting_supply transition과 origin/destination.
- capture: captureEligible, captureApplied, captureReason.
- audit: canonical input hash, canonical output hash, calculation trace version, casualty semantics (combat loss vs explicit death event).

### 25.3 소비자 책임

| Consumer | Contract |
|---|---|
| Player UI | 명령 입력/결과 표시만 수행. 전투력·손실·점령을 자체 계산하지 않음 |
| AI | 플레이어와 같은 command validation/resolver 사용. 별도 AI 전투식 금지 |
| Automation | 명령 예약/실행만 담당. resolver 결과를 재해석하지 않음 |
| Economy | 생산/세금 등 외부 생산 델타를 Q 단위로 공급. 전투 resolver는 생산량을 계산하지 않음 |
| Battle report | CombatResult DTO의 수치를 그대로 표시 |
| World Chronicle | 동일 DTO에서 사건을 생성. 보고서와 다른 수치 재계산 금지 |
| Replay | snapshot + recorded versions로 같은 resolver를 실행하거나 저장된 immutable result를 재생 |
| Save/load | 입력 snapshot/result/version/hash를 보존하고 로드 후 재검증 |
| Balance tools | parameter set만 교체해 같은 golden vectors와 회귀 테스트를 실행 |

### 25.4 규칙 변경과 과거 전투 재현

- 기존 CombatRulesetVersion의 의미는 변경하지 않는다. 규칙 의미를 바꾸면 새 버전을 추가한다.
- BalanceParameterVersion도 불변 스냅샷으로 보존한다. 기존 버전의 숫자를 덮어쓰지 않는다.
- 과거 전투 replay는 전투 당시 두 버전을 사용한다. 최신 밸런스 파라미터로 과거 결과를 다시 계산해 기록을 덮어쓰지 않는다.
- 결과 DTO와 snapshot hash가 불일치하면 replay를 실패 처리하고 임의 보정하지 않는다.



### 25.5 Canonical serialization and hashes

- Hash input/output는 UTF-8 canonical JSON으로 직렬화한다.
- Object key는 UTF-8 byte 기준 사전순, array는 각 DTO 필드에 정의된 canonical order를 따른다. 문자열은 Unicode NFC로 정규화하고 공백/들여쓰기를 넣지 않는다.
- Q/BigInt 값은 canonical base-10 integer string, 일반 정수는 safe integer Number, enum은 고정 ID string으로 직렬화한다. NaN/Infinity/undefined는 금지한다.
- `canonicalInputHash`와 `canonicalOutputHash`는 canonical JSON bytes의 SHA-256이다. hash algorithm과 canonicalization version은 RulesetVersion에 고정한다.
- participantCommandIds는 commandId 오름차순으로 정렬한다. participant stacks는 factionId → sourceTerritoryId → unitId → stackId 순으로 정렬한다.
- 한 initiatingCommandId가 이미 결과를 확정했다면 동일 command의 재시도는 hash 검증 후 기존 결과를 반환한다. 입력 snapshot hash가 달라졌다면 idempotency conflict로 거부한다.

## 26. 독립 골든 벡터 재계산 기록

> 검증 방식: 저장소 런타임 구현과 별개로 Q=1,000,000 BigInt 정수 연산을 사용해 수식을 재계산했다. G-01~G-04의 교정된 입력/기대값은 `scripts/combat-v2-tests.mjs`에 exact-match 회귀 검증을 추가했다. 자동화 실행 결과는 CI 확인 전까지 미확인으로 둔다.

| Vector | Independent expected result | Review status |
|---|---|---|
| G-01 | AttackPowerQ 746500000; DefensePowerQ 400000000; PowerRatioQ 1866250 | corrected; independent arithmetic + exact-match test added (CI pending) |
| G-02 | attackerLossRateQ 133958; defenderLossRateQ 466562; losses A spear 1/archer 1, D spear 3/cavalry 1 | corrected; independent arithmetic pass |
| G-03 | attackerLossRateQ 156999; defenderLossRateQ 293000; losses A spear 1/archer 1, D spear 2/cavalry 0 | corrected; independent arithmetic pass |
| G-04 | exponent 3/2; winnerLossRateQ 392232; attacker losses spear 3/archer 2; defender losses 10 | corrected; independent arithmetic pass |
| G-05 | equal Q powers 500000000/500000000; draw; losses 0/0; no follow-up effects | arithmetic pass |
| G-06 | unopposed RAID; 2 spearmen carry 80; available resource 30; loot 30; losses 0 | arithmetic pass |
| G-07 | loot 100 from gold 100/food 50/wood 50; allocation 50/25/25 | arithmetic pass |
| G-08 | 10 spearmen at lossRateQ 250000; loss 2; survivors 8 | arithmetic pass |
| G-09 | surviving ram 20/wall 5/divisor 4 → wall damage 1; catapult 20/building 4/divisor 5 → building damage 1 | arithmetic pass |
| G-10 | attackerLossRateQ 392232; baseDrop 29; building loyalty damage 5; total damage 34; loyalty 60→26; no capture | corrected; independent arithmetic pass |
| G-11 | Q scale conversion: 1.12→1120000 and 0.88→880000; same inputs preserve same integer outputs | conversion pass; determinism runtime test pending |
| G-12 | wall 0 and building 0 both return damage 0 without division | design review; runtime test pending |
| G-13 | level-5 building tie resolves to lexicographically first canonical building ID | design review; runtime test pending |
| G-14 | local garrison 100 + field support 100 + wall bonus 20 = defense 220; field support receives no wall bonus | arithmetic pass; runtime test pending |
| G-15 | 6 path edges / SPD 3 = 2 game-hours = 7200 game-seconds; at 5x this is 1440 real seconds | arithmetic pass |
| G-16 | loyalty 99 + one 24h peaceful interval = 100; 12h interval gives 0; siege blocks recovery | design review; runtime test pending |
| G-17 | all local garrison participates in defense; losing ASSAULT leaves 0 surviving participating garrison | design review; runtime test pending |
| G-18 | same arrival second/territory sorts cmd-a before cmd-b; cmd-b validates against cmd-a's applied state | design review; runtime test pending |
| G-19 | A=9 spearmen and D=7 spearmen produce 315/315 power; RAID loss rate 0.25 each; losses A=2, D=1; loot 0 | independent arithmetic pass; runtime test pending |
| G-20 | A=100 ram (ATK 30 × counter 0.60) and D=90 ram (DEF_INF 20) produce 1800/1800 power; SKIRMISH loss rate 0.225 each; losses A=22, D=20; surviving ram=78; wall 5/divisor 4 gives damage 1; loyalty/capture 0 | independent arithmetic pass; runtime test pending |

### 26.1 재계산 경계

- G-01~G-10의 산술 expected 값은 현재 Q 연산 순서에 대해 재현됐다. G-05는 ASSAULT/VASSAL_STRIKE 동률이며 RAID/SKIRMISH의 동률은 G-19/G-20을 따른다.
- G-11~G-20은 산술 또는 결정적 정책 분기 기준을 대조했다. 이 중 동시성·원자성·상태 해시 검증은 실제 구현 테스트가 별도로 필요하다.
- 이 검증은 C1 후보 수치의 밸런스 적절성을 승인하지 않는다. 수식의 산술 일관성만 확인한다.
- 런타임 구현 전 G-01~G-20을 TypeScript 테스트로 옮기고, 각 결과 DTO 전체를 exact match 해야 한다.



## 27. 정규 Q 계산 순서와 동률 보정

이 장은 §4–§7의 개념식을 구현 시 서로 다르게 해석하지 않도록 연산 순서를 고정한다. 아래는 계산 계약이며 TypeScript 코드 구현은 별도 승인 후 수행한다.

### 27.1 입력 정규화

1. 모든 병력 수량·레벨은 0 이상의 정수여야 한다. 병력 수량 합계가 안전 정수 범위를 넘을 수 있는 구현은 BigInt를 사용한다.
2. 모든 파라미터 decimal은 JSON Number의 이진 부동소수점 값이 아니라 원본 십진 문자열/정확한 유리수로 파싱한 뒤 floor(value × Q)로 Q 변환한다.
3. Q 파라미터는 허용 범위 검사 후 canonical 정수로 고정한다. 파라미터 이름/값/범위/단위는 ParameterVersion manifest에 포함한다.
4. 모든 ID 정렬은 UTF-8 byte 기준 ordinal 비교를 사용한다. 로케일 정렬, 대소문자 무시, UI 표시명 정렬은 금지한다.

### 27.2 공격력 계산의 단일 반올림 경계

방어 측 구성에는 지역 주둔군과 전투 잠금 시점에 포함된 야전 지원군을 모두 포함한다. 상성 대상 비율은 이 전체 방어 편성의 병종별 수량으로 산출한다. 같은 stackId는 snapshot에 정확히 한 번만 존재해야 하며, 지역 주둔군/야전 지원군 양쪽에 중복 포함되면 입력 검증 실패다.

- counterWeightQ(i) = floor(Σ_j(D_j × counterQ(i,j)) / D_total); D_total>0.
- baseAttackQ(i) = A_i × ATKQ(i).
- effectiveAttackQ(i) = mulQ(mulQ(baseAttackQ(i), counterWeightQ(i)), terrainAttackModifierQ(i)).
- AttackPowerQ = Σ_i effectiveAttackQ(i); 병종 ID 오름차순으로 계산/합산한다.
- counterWeightQ는 병종별 대상 수량에 대해 한 번만 나눗셈한다. 개별 targetShare를 각각 내림해 합계가 Q보다 작아지는 방식은 사용하지 않는다.

### 27.3 방어력 계산의 단일 반올림 경계

- attackerInfantryShareQ = floor(A_infantry × Q / A_total).
- attackerCavalryShareQ = Q - attackerInfantryShareQ. 분류가 두 그룹뿐이므로 합계는 정확히 Q다.
- defContributionQ(j) = floor((A_infantry × DEF_INFQ(j) + A_cavalry × DEF_CAVQ(j)) / A_total).
- 지역 주둔군/야전 지원군 각각에 count × defContributionQ를 적용해 별도 합산한다.
- GarrisonArcherBonusQ = mulQ(localArcherCount × archerDefContributionQ, garrisonArcherDefenseQ - Q).
- WallBonusQ = mulQ(LocalGarrisonDefenseQ, wallLevel × wallDefensePerLevelQ).
- DefensePowerQ = mulQ(LocalGarrisonDefenseQ + FieldSupportDefenseQ + GarrisonArcherBonusQ + WallBonusQ, terrainDefenseModifierQ).
- 성벽/궁수 보너스는 지역 주둔군 항목에만 적용한다. 야전 지원군의 수량·소유 세력·출발지와 관계없이 이 보너스는 적용하지 않는다.

### 27.4 손실·공성·충성도 순서

- 모든 전투력/손실률 Q 연산은 §15.1의 floor 규칙을 사용한다.
- 손실률 Q를 확정한 다음 §6 최대잔여법으로 정수 병력 손실을 배분한다. 공성은 그 정수 손실을 뺀 생존 ram/catapult만 사용한다.
- 공성 피해를 계산한 다음 건물 피해에 따른 충성도 보너스를 계산한다. 충성도 피해는 한 번만 적용한다.
- 점령 적격성은 명령 유형, 결과 코드, 공격 승리, loyaltyAfter, captureProtected를 모두 확인한다. 점령 소유권 변경은 원자적 적용기에서만 수행한다.
- 약탈은 전투 결과 및 생존 병력 수량 확정 후 수행한다. 패배/무효/무교전은 약탈 0이다.
- FOOD는 실제 경과 게임 시간으로 계산하고 전투력/손실률 계산과 분리한다. 같은 elapsed interval에 대해 march updater와 battle applier가 중복 청구하지 않도록 시간 구간 소유자를 하나로 고정한다.

### 27.5 결과 코드 매트릭스

| Result code | 의미 | RAID | SKIRMISH | ASSAULT | VASSAL_STRIKE |
|---|---|---:|---:|---:|---:|
| attacker_win | 공격 전투력 우세 | 허용 | 허용 | 허용 | 허용 |
| defender_win | 방어 전투력 우세 | 허용 | 허용 | 허용 | 허용 |
| equal_exchange | 정확 동률 | RAID 손실식 수행, loot 0 | 사용 안 함 | 사용 안 함 | 사용 안 함 |
| even_skirmish | 정확 동률 | 사용 안 함 | 양측 제한 손실·부분 공성 | 사용 안 함 | 사용 안 함 |
| draw | 정확 동률 | 사용 안 함 | 사용 안 함 | 양측 손실 0, 후속 효과 0 | 양측 손실 0, 후속 효과 0 |
| unopposed | 방어 병력/전투력 0 | 손실 0, 약탈 가능 | no_engagement 처리 | 공격 승리, defender loss 0 | 공격 승리, defender loss 0 |
| no_engagement | SKIRMISH 한쪽 전투력 0 | 사용 안 함 | 양측 손실·공성·충성도 0 | 사용 안 함 | 사용 안 함 |
| rejected | 입력/명령 유효성 실패 | 명령 거부 | 명령 거부 | 명령 거부 | 명령 거부 |

- REINFORCE는 전투 결과 코드가 아니라 병력 배치/지원 명령 결과(reinforce_accepted, reinforce_rejected, reinforce_expired)를 사용한다.
- unopposed는 DefensePowerQ=0인 유효 상태다. no_engagement는 SKIRMISH에서 한쪽 전투력이 0인 특수 종료다. 둘은 같은 코드로 합치지 않는다.
- draw는 ASSAULT/VASSAL_STRIKE에만 적용한다. G-05는 이 명령의 동률 벡터다.

### 27.6 동일 시간대 지원군 도착과 전투 잠금

동일 arrivalGameSecondQ에 도착한 지원군을 배열 순서에 따라 우연히 포함/제외하는 문제를 막기 위해 이벤트 단계를 고정한다.

1. 게임 시간 경계에서 해당 시각까지 도착한 이동/지원 도착 이벤트를 수집한다.
2. 지원 도착 이벤트를 arrivalGameSecondQ → territoryId → commandId 순으로 확정하고 유효 병력을 해당 영지의 field support 후보로 등록한다.
3. 같은 시각의 적대 공격 명령은 arrivalGameSecondQ → territoryId → commandId 순으로 정렬한다.
4. 첫 유효 공격 명령이 영지/참가군 snapshot을 잠근다. 잠금 이후 도착한 지원은 해당 전투에서 제외한다.
5. 같은 영지의 후속 공격 명령은 앞선 전투 결과 적용 후 갱신된 상태에서 다시 검증한다.
6. 하나의 병력 스택은 한 명령에만 예약될 수 있다. 여러 영지에 대한 동시 예약은 시간/영지/명령 정렬 결과상 최초 유효 예약만 승인한다.

이 규칙으로 같은 초에 도착한 지원은 공격 snapshot 전에 반영되며, 잠금 이후 도착한 지원은 반영되지 않는다. 구현 시 지원 도착 단계와 공격 명령 잠금 단계를 하나의 명시적 scheduler phase로 분리한다.

## 28. C1 문서 설계 종료 체크리스트

문서 수준의 C1 후보 설계는 아래 항목을 모두 정의했다. 이는 런타임 테스트 통과나 사용자 승인을 뜻하지 않는다.

- [x] Q 정밀도, 정수 연산, 제곱근/유리수 거듭제곱
- [x] 공격/방어 계산 및 지역 주둔군/야전 지원군 보정 범위
- [x] RAID/SKIRMISH/ASSAULT/VASSAL_STRIKE 결과·손실·동률·무방비 분기
- [x] 정수 손실 최대잔여 배분과 다세력 소유권
- [x] 공성 피해·대상 건물 선택·0레벨 경계
- [x] 충성도 피해·회복·점령 조건
- [x] 신규 월드 초기 영지 후보값 및 명시적 보호 필드
- [x] FOOD·행군·안전 정지·보급 재개·안전 귀환
- [x] 같은 시간대 지원 도착·전투 잠금·동일 영지 명령 순서
- [x] 세이브 호환 후보·마이그레이션 원칙·신규 스키마 요구사항
- [x] 단일 resolver·결과 DTO·모든 소비자 계약
- [x] G-01–G-20 및 속성/경계 검증 정의

**아직 남은 검증/승인:** G-01–G-20을 TypeScript exact-match 테스트로 옮기는 작업, 자동화된 속성/통합 테스트, 사용자 C1 승인, 별도 런타임 구현 승인. 문서 수준 설계가 닫혔더라도 이 네 항목은 완료된 것으로 표시하지 않는다.


## 29. I7 migration preview 검증 경계

- v3 JSON 원본 숫자 토큰을 IEEE-754 Number 변환 없이 보존하는 lossless parser를 사용한다.
- 자원 Q 변환은 exact rational 및 round-half-even 정책을 적용하고 변환 residual을 preview 결과에 기록한다.
- migration preview는 read-only projection이다. GameState v3, localStorage, export/import 및 기존 세이브를 수정하지 않는다.
- 모든 영지의 loyalty, recovery progress, local garrison, local buildings, wall, capture protection, occupation을 명시해야 preview가 ready 상태가 된다.
- 기존 faction pool에서 명시된 병력/건물 배치만 차감한다. heavy_cavalry와 siege_engine은 자동 변환하지 않고 legacy reserve로 보존한다.
- 기존 in-flight march는 원본 payload에 보존하며 CombatMarchOrder로 추정 변환하지 않는다.
- ready_for_approval은 G3 승인이나 실제 migration apply 권한을 뜻하지 않는다. 실제 v3→v4 변환은 별도 명시 승인이 필요하다.


## 30. I8 자동화 QA 진행 기록

- Combat V2 golden vectors G-01~G-04 corrected exact-match tests run as part of `npm run build`.
- Added deterministic property sweep over 624 command/force-size combinations for casualty conservation, non-negative bounded values, and identical replay output hashes.
- Migration preview fixture verifies exact decimal conversion, source payload hash, legacy march ID preservation, explicit config blockers, garrison over-allocation rejection, and no write/apply behavior.
- Full CI is required before marking I8 complete. G3 actual migration approval and G4 production approval remain separate and are not implied by passing automated tests.


## 31. I8 성능 회귀 기준

- resolver는 attacker/defender 각각 1,000개의 독립 스택이 있는 결정론적 RAID fixture로 실행한다.
- 결과 casualty 2,000개와 canonical output hash 형식을 확인하고, CI 환경에서 5초 이내 완료를 회귀 상한으로 둔다.
- 이 기준은 단일 전투 resolver의 bounded regression check이며, 최대 월드 전체 scheduler 성능이나 production release 승인을 의미하지 않는다.


## 32. I8 자동화 검증 결과 및 잔여 게이트

- PR #61: 624개 결정론적 전투력/병력 수량 조합에서 casualty conservation, 값 범위, 재실행 output hash 일치 검증.
- PR #62: 공격/방어 각각 1,000개 스택인 resolver 성능 회귀 검증(5초 상한) 통과.
- TypeScript, production build(전투 exact/property/performance tests 포함), Phase 1–15 회귀 워크플로, Browser Smoke 및 T8 Battle Arrival E2E가 모두 통과했다.
- 수동 QA, 실제 v3 migration apply, rollback rehearsal, production 배포는 완료로 표시하지 않는다. 실제 migration은 G3, production은 G4 별도 승인 대상이다.


## 33. G3 승인 및 staging 검증 계약

- 사용자 G3 승인: v3 원본을 보존하는 sidecar migration staging 진행 허가(2026-12-13).
- Active save key는 read-only로 취급한다. 원문 hash와 preview projection hash를 검증하고, backup key를 먼저 기록한 후 sidecar를 쓴다.
- 동일 migrationId의 재실행은 idempotent, 다른 payload/config의 key 충돌은 fail-closed.
- rollback/discard는 sidecar만 제거하며 v3 원본과 backup을 유지한다.
- 실제 사용자 세이브는 각 영지 initial-state config를 명시적으로 제공해야 한다. v3에 없는 loyalty/garrison/building/occupation을 자동 추정하지 않는다.
- G4/manual QA 이전 active save 전환과 v4 live consumer activation은 금지한다.
