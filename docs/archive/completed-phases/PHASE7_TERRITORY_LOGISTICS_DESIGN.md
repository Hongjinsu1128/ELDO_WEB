# ELDORIA Phase 7 — 타일 영토·연결망·보급·이동 설계

## 1. 목적
현재 ELDORIA는 48×32 시드 월드를 생성하고 모든 타일의 지형·기후대를 계산하지만, 저장되는 소유권은 거점 좌표(TerritoryState)에 한정된다. 보급 BFS 역시 저장된 거점 좌표 사이의 4방향 인접만 사용하며, 행군은 출발지와 목적지 사이의 직선 거리로 시간을 계산한다. Phase 7은 이 세 모델을 공통 타일 월드 기반으로 단계적으로 통합한다.

## 2. 확인된 현재 구조
- src/core/worldGen.ts: WorldTile은 x/y, climateZone, terrain을 포함하며 기본 월드는 48×32.
- src/core/storage.ts: GameState에는 territories와 marches가 저장되지만 전체 타일 배열/타일 소유권은 저장되지 않는다. TerritoryState는 거점 소유 세력과 좌표를 가진다.
- src/core/supply.ts: 자기 세력과 직속 종주국/직속 봉신 영토만 공유하는 결정론적 4방향 BFS. 현재 그래프 정점은 TerritoryState 좌표다.
- src/core/march.ts: 유클리드 직선 거리와 부대 최저 이동속도로 이동 시간을 산출한다.
- src/rendering/pixi/createPixiApp.ts: 시드로 월드를 다시 생성해 지형을 렌더링하고, 거점 좌표에만 소유권 오버레이를 표시한다.
- src/core/storage.ts: 저장 스키마 버전은 현재 1이며 검증은 명시적이다.

## 3. 목표 아키텍처
1. **월드 타일 단일 출처:** Core가 월드 크기/타일 지형/기후대 및 소유권을 일관되게 조회한다. 월드 생성 결과는 시드에서 결정론적으로 복원 가능해야 한다.
2. **거점과 타일 소유권 분리:** 거점은 도시·마을·유적 및 유산의 정체성을 유지하고, 타일은 통제 세력을 나타낸다. 거점 점령과 주변 타일 통제 전이는 명시적 규칙으로 연결한다.
3. **공통 그래프:** 보급과 행군은 동일한 좌표/인접 정의를 사용하되, 통과 가능 조건과 비용은 목적에 따라 분리한다.
4. **Core 권위:** 점령, 보급, 경로 탐색 결과는 순수 TypeScript Core가 판정한다. UI/Pixi는 상태를 표시하고 명령만 전달한다.
5. **결정론:** 동일 시드·상태·명령에 대해 동일한 소유권 및 경로 결과를 보장한다.

## 4. 단계별 구현 순서
로드맵의 Task 7.1~7.5를 따른다.

### 7.1 타일 데이터와 저장 호환성
먼저 데이터 모델과 마이그레이션을 구축한다. 기존 세이브는 시드에서 타일 지형을 재생성하고 기존 거점의 소유권만 안전하게 매핑한다. 소유권 확장 규칙이 확정되기 전에는 거점 이외 타일을 임의로 소유 처리하지 않는다.

### 7.2 타일 점령과 연속성
점령 범위, 자동 확장 여부, 고립 영토 규칙을 확정한 후 Core 명령과 전이 테스트를 추가한다. 규칙 결정 전에 반경 기반/최근접 거점 기반 자동 점령을 구현하지 않는다.

### 7.3 타일 보급
현 BFS의 봉신 공유 범위 및 야전 식량 페널티를 유지하면서 그래프 정점만 실제 통제 타일로 교체한다. 형제 봉신/중첩 봉신 공유를 새로 허용하지 않는다.

### 7.4 지형 기반 행군
타일 경로 탐색 및 경로별 이동 비용을 도입한다. 지형 수치와 도로 규칙은 설정/사용자 승인 없이 추정하지 않는다. 기존 행군 세이브의 경로 복원 또는 안전한 재계산을 정의한다.

### 7.5 지도 표현
타일 소유권, 연결 경계, 보급 경로 및 행군 경로를 구분해 표시한다. 지도 성능과 선택/줌/팬 동작을 회귀 검증한다.

## 5. 세이브 마이그레이션 원칙
- 현재 스키마 버전 1을 읽을 수 있어야 한다.
- 기존 TerritoryState의 소유권·거점 종류·유산 ID, 봉신 관계, 행군, 자원, 승리 상태를 보존한다.
- 타일 배열은 worldSeed에서 재구성할 수 있는지 검증한다. 타일 소유권은 7.2의 규칙이 승인되기 전까지 기존 거점 좌표에만 매핑한다.
- 저장 형식을 변경할 경우 버전 증가, 마이그레이션, round-trip 및 손상 데이터 거부 테스트를 함께 제공한다.

## 6. 미결정 규칙 — 별도 승인 필요
- 거점 점령 시 주변 타일 통제 범위와 확장 방식
- 비연속 영토 및 고립 타일의 허용/효과
- 타일별 이동 비용과 전투 지형 보정의 구체 수치
- 도로 건설의 존재, 비용, 시간 및 이동 효과
- 타일 확장/점령의 자원·시간·명성 비용

## 7. 품질 게이트
각 Task는 별도 PR로 제출한다. TypeScript, 프로덕션 빌드, 관련 Core/AI 회귀, Runtime Browser Smoke 및 T8 Battle Arrival E2E를 실행한다. 실패 또는 미실행 검증이 있으면 병합하지 않는다. 모든 필수 검증이 통과하고 PR이 mergeable일 때 squash 병합한다.


## Task 7.2 implementation note
Settlement capture updates exactly the tile at the settlement coordinate. This follows the existing setting that villages/ruins change hands through capture while avoiding an unapproved radius or automatic territorial expansion. `getTileControlComponents` reports 4-direction connected components deterministically; isolated components are observable but do not receive an invented gameplay penalty. Any broader claim/expansion rule remains a separate decision.


## Task 7.3 implementation note
Supply routing now traverses the full 4-direction tile graph, using only tiles owned by the faction and its direct overlord/direct vassals. Hostile and neutral tiles remain impassable; hostile/neutral destinations terminate at an adjacent friendly tile. Existing `supplyPathTerritoryIds` remains as a derived compatibility field while `supplyPathTileKeys` stores the complete route.


## Task 7.4 implementation note
Marches now persist a deterministic 4-direction tile route and reverse it for the return leg. The pathfinder accepts caller-supplied positive terrain-entry costs and defaults unspecified terrain to equal cost 1. March duration intentionally remains the existing CORE SPEC distance/slowest-unit calculation; no terrain movement modifiers are activated until their values are specified in the setting or explicitly approved.


## Task 7.5 implementation note
Pixi now renders faction control as tile fills and ownership boundaries, displays each march's stored tile route and connected supply routes as separate layers, and reports the selected tile's terrain, climate and controlling faction. The browser smoke test verifies that the world map canvas mounts with a non-zero renderable size.


## Task 7.4 completion note
March duration now uses the number of cardinal tile edges in the deterministic route, divided by the slowest deployed unit movement speed (including existing relic march-speed effects). The outbound route is persisted and reversed for the return leg; disconnected tile graphs reject dispatch. The setting and CORE SPEC do not define movement costs for the current WorldTile terrain taxonomy, so all terrain entry costs remain equal to 1 and no terrain-specific speed bonus/penalty is invented. The pathfinder retains an explicit positive terrain-cost table for later approved balance values.
