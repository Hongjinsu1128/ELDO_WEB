# 전투 시스템 구현 로드맵 — Combat Implementation Plan v0.1

> 상태: **I0–I7 구현 병합 완료 / I8 자동화 QA·성능 검증 완료; 수동 QA/G3/G4 게이트 대기(2026-12-13)**
> 선행 문서: `UNIFIED_COMBAT_RULEBOOK_DRAFT.md` (C0 승인), `COMBAT_C1_FORMULA_TEST_DRAFT.md` (C1 v0.4 사용자 승인 완료; G-01~G-04 기대값은 PR #59에서 교정)
> 목적: C1 승인 이후 실제 웹 런타임에 통합할 때 작업 순서·의존성·검증·롤백 기준을 고정한다.
> 범위: 본 계획에 따른 단계별 런타임 구현은 사용자 승인되었다. GameState/세이브 스키마 전환은 I7 및 G3 검증 이후, 실제 세이브 마이그레이션은 dry-run·미리보기·별도 승인 이후에만 허용한다. Production 배포는 G4 별도 승인 전까지 금지한다.

---

## 1. 구현 원칙

1. 기존 전투 코드를 새 규칙과 병렬로 유지하지 않는다. 전환 완료 시 단일 resolver만 존재해야 한다.
2. UI, AI, 자동 명령, 전투 보고서, Chronicle, replay는 같은 CombatResult를 소비한다.
3. 계산(resolver)과 적용(applier)을 분리한다. resolver는 순수 함수이고 applier만 상태를 변경한다.
4. CombatRulesetVersion, BalanceParameterVersion, SaveSchemaVersion, WorldGenerationVersion을 독립 관리한다.
5. 구 세이브에 없는 영지별 병력·건물·충성도를 추정해 만들지 않는다.
6. 신규 전투는 검증된 신규 스키마와 명시적인 병력 배치 이후에만 허용한다.
7. 모든 단계는 이전 단계의 테스트를 유지해야 하며, 새 단계가 실패하면 기능 플래그/릴리스 게이트로 신규 규칙을 비활성화한다.
8. C1 후보값은 밸런스 검토 전까지 런타임 상수로 복사하지 않는다.

## 2. 단계 및 의존성

| Stage | 작업 | 주요 산출물 | 통과 조건 |
|---|---|---|---|
| I0 | 승인 기준 동결 | 승인된 C0/C1 결정표, 파라미터 manifest | C1 승인 및 구현 승인 기록 |
| I1 | 도메인 타입/버전 모델 | CombatInput, CombatResult, UnitStack, TerritoryCombatState | 타입·스키마 검증, 기존 저장 영향 없음 |
| I2 | 고정소수점 계산 코어 | Q arithmetic, rational power, deterministic sorting | G-01~G-20 exact match |
| I3 | 단일 순수 resolver | command validator, power/casualty/siege/loyalty/loot result | 모든 명령별 단위·속성 테스트 통과 |
| I4 | 원자적 applier | reservation, idempotency, transaction rollback | 중복 적용/부분 적용 0건 |
| I5 | 이동·보급·주둔 통합 | march state machine, FOOD ledger, support arrivals | 이동/보급/전투 경계 E2E 통과 |
| I6 | 소비자 전환 | player UI, AI, automation, report, Chronicle, replay | 소비자별 계산식 중복 0건 |
| I7 | 저장 호환·마이그레이션 | schema version, dry-run, migration preview/commit | v3 원본 보존·왕복 검증 |
| I8 | 릴리스 검증 | 회귀·브라우저·성능·수동 QA 결과 | 모든 필수 체크와 롤백 리허설 통과 |

의존성은 I0 → I1 → I2 → I3 → I4 → I5 → I6 → I7 → I8이다. I5와 I6의 일부 독립 작업은 I3 이후 병렬 설계가 가능하지만, 통합 브랜치에 병합하는 순서는 위 의존성을 따른다.

## 3. I0 — 승인 기준 동결

- C0 승인 ledger의 U1–U15를 변경 없이 기준으로 고정한다.
- C1 후보 중 수식, Q 연산, 경계, 초기 영지 값, 충성도 회복, 보급, 동시성, migration을 승인/보류/수정으로 분류한다.
- 승인된 BalanceParameterVersion manifest를 만든다. manifest는 모든 파라미터 ID, Q 값, 원래 decimal 문자열, 허용 범위, 단위, 적용 대상, 출처를 가진다.
- 미승인 후보값은 resolver에 기본값으로 내장하지 않는다.
- 기존 CORE SPEC와 런타임 수치가 남아 있는 경우 legacy reference로만 표시하고 새 규칙 계산에 섞지 않는다.

Exit: 승인된 결정표와 파라미터 manifest가 리뷰되고, 구현 승인 범위가 명시되어야 한다.

## 4. I1 — 도메인 타입과 버전 경계

필수 도메인 타입:
- CombatCommand: commandId, ownerFactionId, commandType, targetTerritoryId, origin, arrivalGameSecondQ, explicit options.
- UnitStack: stackId, ownerFactionId, unitId, quantity, sourceTerritoryId, currentLocation, state.
- TerritoryCombatState: ownerFactionId, loyalty/resistance, captureProtected + reason/source, localGarrison, localBuildings, wallLevel, occupation/siege state, visualTerrainId, combatTerrainId.
- CombatInputSnapshot: battleId, immutable command, participant stacks, territory snapshot, modifiers, terrain, rulesetVersion, balanceParameterVersion.
- CombatResult: outcome, power, casualty allocation, siege, loyalty, capture eligibility, loot, upkeep, movement transitions, audit hashes.

금지:
- 임시 전투 편성으로 원본 UnitStack을 복제하지 않는다.
- 소유 세력을 잃는 병종 합산을 하지 않는다.
- Q 정수/대형 수량을 JavaScript Number에 넣지 않는다.
- local garrison와 field support를 같은 방어 보정 그룹으로 합치지 않는다.

Exit: 타입 검증과 canonical serialization 테스트가 통과하고, 현재 v3 저장 데이터는 읽기 전용으로 유지된다.

## 5. I2–I3 — 계산 코어와 resolver

구현 순서:
1. decimal string → Q 정수 변환, mulQ/divQ, floor nth-root, rational exponent.
2. canonical ID comparator와 stable sort.
3. 입력 validator와 명령별 허용/금지 효과 검사.
4. 공격/방어력 계산 및 무방비 분기.
5. RAID/SKIRMISH/ASSAULT/VASSAL_STRIKE 손실률과 결과 코드.
6. 소유자/병종/스택별 최대잔여 손실 배분.
7. 생존 공성 병기 기준 성벽/건물 피해.
8. 충성도 피해/회복 분리 및 capture eligibility.
9. 약탈 비례 배분 및 자원 상한.
10. 결과 DTO의 canonical hash와 trace.

테스트:
- G-01~G-20 모든 필드 exact match.
- 25개 상성 셀, 네 전투 지형, 모든 명령×모든 결과 분기.
- 0, 1, 상한, 상한 직전/직후, 정수 나눗셈 나머지 동률.
- 대규모 병력과 Q 중간값의 BigInt 범위.
- 무작위 property test는 seed와 실패 입력을 저장해 항상 재현 가능해야 한다.

Exit: resolver는 동일 입력에서 byte-identical CombatResult를 반환하며 외부 상태를 변경하지 않는다.

## 6. I4 — 원자적 결과 적용기

- 모든 참가 stack을 예약하고 snapshot hash를 잠근다.
- resolver 결과를 applier에 한 번만 전달한다.
- commandId/battleId unique key로 중복 적용을 차단한다.
- 병력 손실, 자원/식량 정산, 건물/성벽, 충성도, owner, march state, Chronicle event를 하나의 트랜잭션으로 적용한다.
- 적용 중간 실패를 주입해 모든 도메인 변경이 rollback되는지 검증한다.
- 재시도는 resolver를 재호출해 새 결과를 만들지 않고 저장된 결과 DTO를 반환한다.

Exit: duplicate command, stale snapshot, partial write, transaction rollback 테스트가 모두 통과한다.

## 7. I5–I6 — 이동·보급·모든 소비자 통합

- March state machine에 outbound, awaiting_supply, returning, occupying, garrison/stationed 상태를 명시한다.
- 시간 구간별 FOOD 차감 책임자를 하나로 지정한다. march updater와 battle applier의 동일 구간 중복 차감을 금지한다.
- 안전 정지 지점과 재개 조건은 C1 승인 계약을 그대로 구현한다.
- REINFORCE는 실제 origin garrison에서 예약하고, 전투 종료/hold timeout 후 원점 또는 안전 귀환 노드로 복귀한다.
- 같은 시각 지원 도착은 scheduler의 지원 도착 phase에서 먼저 등록한 뒤 공격 snapshot을 잠근다.
- UI는 명령 가능 여부와 resolver 결과만 표시한다. UI 내부 전투력·손실·점령 계산은 제거한다.
- AI와 automation은 player와 동일한 command validator/resolver를 호출한다.
- BattleReport/Chronicle/replay는 저장된 CombatResult와 immutable snapshot을 사용한다.

Exit: 플레이어/AI/자동 전투가 같은 입력에서 같은 결과를 내고, 보고서·Chronicle·replay·저장 값이 일치한다.

## 8. I7 — v3 세이브 호환·마이그레이션 preview

I7은 기존 GameState v3를 변경하지 않는 read-only migration preview까지 구현했다.

1. 원본 v3 JSON을 lossless parser로 읽고 모든 숫자 토큰을 원문 decimal/exponent 문자열로 보존한다. IEEE-754 Number를 거치지 않는다.
2. 자원값은 exact rational parsing과 round-half-even으로 Q 변환하며, 원문 토큰 및 residual을 preview report에 남긴다. 전투 파라미터 변환의 floor 규칙과 혼용하지 않는다.
3. source payload hash, migration config hash, target schema version으로 deterministic migrationId를 만든다.
4. 저장된 worldSeed/크기와 worldGenerationVersion을 명시하고, 재생성된 타일·기후·territory owner 일치 및 시각 지형→전투 지형 매핑을 검증한다. volcanic→highland는 provisional warning이다.
5. 모든 영지의 loyalty, recovery progress, local garrison(빈 배열 포함), local buildings(빈 객체 포함), wall, capture protection, occupation을 명시적으로 제공해야 한다. 누락/불일치는 preview blocked다.
6. 명시 config의 spearman/archer garrison과 local building/wall만 기존 faction pool에서 차감한다. 자동 병력/건물 분배는 하지 않으며, heavy_cavalry와 siege_engine은 legacy reserve로 그대로 보존한다.
7. 기존 in-flight march는 원본 v3 payload에 보존한다. 일부 필드만 보고 CombatMarchOrder를 추정 생성하지 않는다.
8. preview는 projection/report만 반환한다. GameState v3, localStorage, export/import, 기존 save에 대한 write/apply 함수는 없다.
9. ready_for_approval은 migration 승인이 아니다. G3 승인은 v3 원본 백업을 보존하는 v4 sidecar staging만 허용한다. 활성 save 교체/consumer 전환은 실세이브 수동 QA와 G4 이후 별도 단계다.

Exit: fixture dry-run, 원본 hash/legacy march 보존, deterministic migrationId, 누락/초과 배치 blocker, TypeScript/build 및 기존 회귀 검증 통과. G3 승인 후에도 원본 v3 key를 유지하는 sidecar staging만 허용하며, 활성 save 교체는 G4/수동 QA 이전 금지.
 
## 9. I8 — 출시 전 필수 검증

현재 상태: 자동화 QA 통과. G3는 사용자가 승인했으며 비파괴 v4 sidecar staging 구현·검증되어 PR #64로 main에 병합되었다. 실제 저장 데이터별 명시 config와 수동 QA는 미완료이며, Combat V2는 기존 GameState v3의 live consumer로 전환되지 않았다. 활성 save 전환/production release는 G4 단계로 분리한다.

- Unit: Q arithmetic, formulas, validator, command semantics, state transitions.
- Property: force conservation, resource conservation, ownership uniqueness, deterministic output, idempotency. PR #61 adds a deterministic 624-case casualty-conservation/replay-stability sweep.
- Performance: PR #62 adds a 1,000-stack-per-side resolver test with a generous 5-second CI ceiling; this is a regression guard, not a claim about production-scale world simulation.
- Integration: isolated applier transaction, save/load/replay DTO, read-only migration preview, AI/player parity, Chronicle/replay parity. Live v3 consumer activation remains blocked until G3.
- Browser E2E: legacy march arrival, reinforcement timing, battle lock, supply pause/resume, capture, retreat, legacy reserve. Combat V2 domain behavior is covered by deterministic Node tests until the approved state migration exists.
- Regression: Phase 1–15 기존 테스트 전부 유지.
- Performance: 최대 병력/세력/영지 수에서 resolver와 scheduler 비용 측정.
- Manual QA (pending): 새 월드 생성, 기존 v3 save 선택/백업, read-only preview, 전투 5개 명령, 새로고침/재접속, 전투 기록 재생. G3 전에는 실제 save migration/apply를 시도하지 않는다.
- Automated QA: PR #61 property sweep(624 cases), PR #62 1,000-stack-per-side resolver performance guard, TypeScript/build, Phase 1–15 regression and browser workflows passed.
- Remaining I8: manual QA, broader full-world scheduler performance measurement. G3 승인 후 migration sidecar staging is permitted; actual active-save cutover and rollback rehearsal remain G4/manual-QA work.
- Release gate: 자동 검증 100% 통과, 중대한 결함 0, 미해결 migration data loss 0, rollback 리허설 통과, 수동 QA 완료.

## 10. 롤백·중단 기준

- Q 계산/골든 벡터 불일치: 해당 단계 중단. 기대값을 임의로 바꾸지 말고 수식/연산 순서부터 검토한다.
- 병력/자원 보존 실패 또는 중복 적용: 즉시 릴리스 차단.
- 기존 세이브 원본 훼손 또는 자동 병력 생성: 즉시 롤백.
- 플레이어/AI/Chronicle 결과 불일치: 신규 전투 기능 비활성화.
- 지형 매핑 누락/unknown ID: 명령 거부, plains 자동 대체 금지.
- migration 실패: 원본 v3 복원. 부분 변환본을 저장하지 않는다.
- 브라우저 수동 QA 미완료: production release 금지.

## 11. 승인 게이트

| Gate | 필요한 승인 | 허용되는 작업 |
|---|---|---|
| G0 | C0 승인 완료 | C1 설계 작성 |
| G1 | C1 수식·정책 후보 사용자 승인 | 런타임 구현 PR 착수 |
| G2 | resolver/DTO 설계 리뷰 승인 | 계산 코어 구현 |
| G3 | migration 설계 및 dry-run 승인 | schema/migration 구현 |
| G4 | 전체 자동·수동 QA 통과 및 사용자 출시 승인 | production 배포 |

2026-12-13 사용자 명시 승인으로 G1(C1 수식·정책 후보 및 런타임 구현 착수)을 충족했다. 승인 범위는 C1 v0.4와 본 계획 I0–I8의 순차 구현이다. C1의 모든 수치는 불변 법칙이 아니라 BalanceParameterVersion 후보값으로 등록하며, 구현 중 산술/정책 모순이 발견되면 기대값을 임의 변경하지 않고 해당 항목을 격리한다. G2(계산 코어/DTO 검토)는 I1–I3 결과 확인 후, G3(마이그레이션)는 별도 dry-run 결과 확인 후, G4(출시)는 전체 QA 이후 별도 승인으로 유지한다.

승인 기록:
- 승인일: 2026-12-13
- 승인자: 프로젝트 소유자(대화상 명시 승인)
- 승인 대상: C1 v0.4 설계 후보를 구현 기준으로 채택, I0–I8 순차 착수
- 승인 제외: production 배포, 실제 세이브 변환/덮어쓰기, 미검증 데이터 자동 보정
- 현재 진행: I0–I7 기반 구현 및 read-only migration preview 완료(PR #54~#57, #59~#61 병합); I8 자동화 QA/성능 검증 통과(PR #61~#62); 수동 QA는 미완료. G3 비파괴 sidecar staging 구현·CI 검증·main 병합 완료(PR #64); 실세이브별 config/수동 QA 및 G4 활성화·production 승인 대기


---

## 12. 완료 정의

전투 시스템 구현이 완료되었다고 선언하려면 다음이 모두 참이어야 한다.

- 하나의 정규 resolver와 하나의 원자적 applier만 사용한다.
- 모든 소비자가 동일한 CombatResult를 사용한다.
- G-01~G-20 및 property/integration/E2E 테스트가 통과한다. G-01~G-04 교정 exact-match, 624-case deterministic property sweep, 1,000-stack-per-side performance regression은 build에 연결되어 있다.
- 기존 v3 세이브 원본 보존과 명시적 migration 검증이 통과한다.
- ruleset/parameter/schema/world-generation 버전이 모두 기록된다.
- 전투 보고서와 Chronicle은 결과를 재계산하지 않는다.
- production에서 legacy 전투 계산 경로가 제거되었거나 격리되어 있다.
- 롤백과 수동 QA가 완료되고 사용자 출시 승인을 받았다.


## 13. 골든 벡터 기준값 교정 기록

### G-01~G-04 — 방어력 기준 및 파생 기대값 교정

- C1 §4/§27.3에 따라 방어 기여 DEF_INF/DEF_CAV 선택은 공격군의 비기병/기병 구성비로 결정한다.
- G-01 공격군은 전원 비기병이므로 수비 창병·기병 모두 DEF_INF를 사용한다.
- 따라서 DefensePower는 `8×45 + 2×20 = 400`, PowerRatio는 1.866250이다. 기존 450/1.658888은 수비 기병에 DEF_CAV를 적용한 잘못된 기준값이었다.
- G-02 RAID, G-03 SKIRMISH, G-04 ASSAULT 및 G-10 충성도 기대값을 동일한 교정 전투력 기준으로 독립 재계산했다.
- PR #59에서 골든 벡터 문서와 exact-match 회귀 검증을 수정했다. 전투 규칙, 계산식, 병종 능력치, BalanceParameterVersion 값은 변경하지 않았다.

### G-20 입력 해석

G-20의 90 ram 방어군은 field support로 해석한다. C1 §4/§27.3에 따라 성벽 보너스는 local garrison에만 적용되므로, field support 90 ram은 wallLevel 5가 있어도 wall defense bonus를 받지 않는다. 공성 피해는 동일 영지 wallLevel 5를 대상으로 계산한다.


## 14. 2026-12-13 구현 진행 기록

- I0: 사용자 C1 v0.4 및 I0–I8 구현 승인 기록 완료.
- I1: canonical domain DTO, UnitStack/TerritoryCombatState, RulesetVersion/BalanceParameterVersion 분리 완료.
- I2: BigInt Q=1,000,000 arithmetic, decimal string parser, rational exponent, parameter manifest/validator 구현. 런타임 exact tests는 build에 연결됨.
- I3: 순수 resolver 구현. RAID/SKIRMISH/ASSAULT/VASSAL_STRIKE, 무방비/동률, 최대잔여 손실 배분, 공성·충성도·약탈, SHA-256 output hash 구현. G-01~G-04 교정 기대값 exact-match와 G-05~G-20 벡터/경계 테스트를 함께 검증한다.
- I4: canonical JSON/SHA-256, stack reservation, territory lock, copy-on-write atomic applier, idempotency ledger, rollback and Chronicle event 구현. PR #55 병합 완료.
- I5: slowest-unit movement, per-edge terrain modifier, safe-stop food reservation, awaiting_supply/resume, fractional FOOD remainder, owner-paid upkeep, friendly return tie-break, support-arrival-first tick ordering 구현. PR #56 병합 완료.
- I6: 동일 CombatResult에서 player report view, faction-side AI outcome, Chronicle event, replay/save record를 파생하는 adapter 구현. replay canonical serialization/BigInt revival 및 resolver 재실행 검증 추가. PR #57 병합 완료. 실제 GameState v3 consumer 전환은 I7 migration preview 및 G3 승인 이후까지 보류.

검증 경계:
- PR #54 병합 커밋: `8a6315dce3d71adc090867ef69ad7ddf51b974f3`.
- PR #55: `https://github.com/Hongjinsu1128/first/pull/55`.
- G-01~G-04는 PR #59에서 교정된 기대값을 기준으로 exact-match 회귀 테스트에 포함했다.
- I4는 신규 격리 도메인 state에서만 동작한다. GameState v3, legacy combat, existing save payloads는 변경하지 않았다.
- 실제 v3 migration은 I7/G3 승인 전 수행하지 않는다. Production release는 G4 승인 전 수행하지 않는다.


## 15. I5 구현 기록 — 이동·보급·FOOD

- 이동 속도는 참여 병종 중 최저 SPD를 사용하고, 각 경계 타일의 이동 modifier를 edge당 한 번 적용한다.
- 이동 시간과 FOOD 비용은 Q=1,000,000 BigInt 연산으로 계산한다. 실시간 gameSpeed는 game clock 변환에만 적용한다.
- 신규 파병은 다음 안전 보급 정지 지점까지의 forecast FOOD를 검사하고, 부족하면 거부한다. 다음 구간의 FOOD만 예약하며 전체 경로를 선불 차감하지 않는다.
- 안전 정지점 도착 후 `awaiting_supply`로 전환하고, 다음 구간 비용을 감당할 때만 재개한다.
- FOOD remainder는 3600 분모의 정수 나머지로 보존해 tick 분할에 따른 손실을 방지한다.
- 보급 부족은 병력 손실/기아 사망을 만들지 않는다. 소유 faction의 unreserved food만 소비하고 잔액을 음수로 만들지 않는다.
- 지원 도착은 동일 tick 공격 lock/resolution보다 먼저 처리하며, 동률 순서는 arrivalGameSecondQ→territoryId→commandId의 UTF-8 순서다.
- 경로 탐색과 friendly-supply 소유권은 잠금된 입력으로 제공한다. I5 모듈은 경로/소유권을 임의 추정하지 않는다.
- PR #56: `https://github.com/Hongjinsu1128/first/pull/56`. 아직 CI 검증 중.


## 16. I6 구현 기록 — 단일 결과 소비자 어댑터

- Player report, AI assessment, Chronicle event, replay/save record는 모두 같은 `CombatResult` DTO에서 파생한다. UI/AI에서 공격력·방어력·손실을 재계산하지 않는다.
- AI adapter는 다중 소유자 전투에서 자기 손실, 아군 손실, 적군 손실을 side별로 분리한다. VASSAL_STRIKE 참여 vassal도 공격 측 결과를 공유한다.
- Replay record는 CombatRulesetVersion, BalanceParameterVersion, SaveSchemaVersion, WorldGenerationVersion, canonical input/output hash, immutable input snapshot, result DTO를 각각 보존한다. WorldGenerationVersion은 input hash에 포함된다.
- Replay serialize/deserialize는 BigInt Q 필드를 손실 없이 왕복하고, 재생 시 동일 resolver를 다시 실행해 output hash를 검증한다.
- Settlement와 downstream consumer는 동일한 `createCombatChronicleEvent` 생성기를 공유한다. `CombatChronicleEvent`는 WorldGenerationVersion, canonical input snapshot hash, canonical output hash도 기록한다. 현행 GameState v3 Chronicle union/저장 구조에는 아직 삽입하지 않는다.
- AI의 `evaluateCombatForAI`는 같은 pure resolver를 직접 호출하고, 다중 소유자 전투의 own/friendly/opposing loss 및 side-level 승패를 파생한다. UI report view model과 AI adapter는 현재 legacy 소비자에 아직 연결하지 않았다. I7 state adapter/migration과 I8 QA 전에 live consumer 전환을 주장하지 않는다.
- PR #57: `https://github.com/Hongjinsu1128/first/pull/57` 병합 완료.
- PR #59: `https://github.com/Hongjinsu1128/first/pull/59` 골든 벡터 기준값 교정 및 exact-match 검증 병합 완료.


## 17. I7 구현 기록 — lossless v3 migration preview

- 원본 JSON의 숫자 토큰을 IEEE-754 `Number`로 바꾸지 않는 lossless parser를 추가했다. 지수 표기와 소수점 원문을 decimal rational로 변환한다.
- Q 변환은 exact rational 기반 round-half-even을 사용하고, 원문 토큰과 residual numerator/denominator를 preview에 남긴다.
- GameState v3 envelope/state schema를 모두 확인하고, source payload hash와 config hash로 deterministic migrationId를 만든다.
- 저장된 worldSeed/크기에서 world를 재생성해 타일/기후를 비교하고, 시각 지형→전투 지형 매핑을 검증한다. volcanic→highland는 provisional warning이다.
- 각 영지마다 loyalty, loyalty recovery progress, garrison(빈 배열 포함), local buildings(빈 객체 포함), wall, capture protection, occupation을 명시적으로 제공해야 한다. 하나라도 빠지면 preview는 blocked다.
- 명시 배치된 spearman/archer garrison과 local building/wall만 기존 faction pool에서 차감한다. heavy_cavalry와 siege_engine은 legacy reserve에 그대로 남기며 cavalry/ram/catapult으로 자동 변환하지 않는다.
- 기존 march는 원본 v3 payload에 그대로 보존하고 CombatMarchOrder로 추정 변환하지 않는다.
- PR #58은 projection만 반환한다. localStorage/export/import/기존 save를 수정하는 migration apply 함수는 없다. 실제 v3→v4 적용은 G3 별도 명시 승인 후에만 가능하다.


## 18. G3 승인 후 비파괴 마이그레이션 staging (PR #64 merged)

- 2026-12-13 사용자 G3 승인 기록: v3→v4 전환을 위한 비파괴 staging 구현을 진행한다.
- `migrationApply.ts`는 현재 활성 v3 save의 원문 hash가 preview 시점과 일치할 때만 동작한다.
- 원본 v3 payload를 별도 backup key에 먼저 저장하고 read-after-write 검증한다. 이후 BigInt를 decimal string으로 보존한 canonical v4 projection sidecar를 저장·재검증한다.
- active v3 key는 덮어쓰거나 삭제하지 않는다. 동일 migrationId 재실행은 idempotent이며, 충돌/원본 변경/preview blocker가 있으면 중단한다.
- sidecar 폐기는 staged archive만 제거하며 원본 backup과 active v3 save를 유지한다.
- 이 저장소 작업 환경에는 사용자의 실제 browser localStorage/save payload가 제공되지 않았고, v3에는 loyalty/garrison/local building 등 영지별 combat state가 없다. 따라서 실세이브 staging에는 전체 영지의 명시 initial-state config가 필요하다. 누락 상태를 임의 추정하지 않는다.
- G4/manual QA 전에는 active save key 교체, v4 consumer 활성화, production 배포를 하지 않는다.
