# Phase 8.1 — World Chronicle 설계

## 이벤트 스키마 (`src/core/chronicle.ts`)
`ChronicleEvent` = `{ id, seq, type, atSeconds, primaryFactionId, primaryFactionName, secondaryFactionId?, secondaryFactionName?, territoryId?, territoryName?, data }`

- `seq`: 1부터 시작하는 append-only 순번이며 항상 `index + 1`. `id = chr_` + 6자리 0패딩 `seq` (결정론적, 충돌 불가).
- `atSeconds`: 기록 시점의 `state.elapsedSeconds`. 로그 전체에서 단조 비감소(기록 시 clamp, 로드 시 검증).
- 세력 이름은 기록 시점 스냅샷으로 저장하여 이후 이름 변경에 영향받지 않는다. 세력 ID는 안정 참조.
- 현재 영토 도메인에는 고유 이름 필드가 없으므로, 거점 종류와 좌표로 만든 설명형 위치명(예: `수도 (x, y)`, `도시 (x, y)`)을 `territoryName`에 기록 시점 스냅샷으로 저장한다. 정식 고유 지명은 아니며, 추후 지명 시스템 도입 시 신규 이벤트부터 해당 이름을 저장한다. 기존 이벤트의 `territoryName` 누락은 허용하고 UI는 `territoryId`로 대체한다.
- 분류(category)는 `type`에서 파생되므로 저장하지 않는다 (`CHRONICLE_EVENT_CATEGORY`).

| 분류 | type | primary / secondary | data |
|---|---|---|---|
| 군사 | `battle_resolved` | 공격자 / 방어자(중립이면 없음), territoryId | `winner, captured, attackerLosses, defenderLosses` |
| 영토 | `territory_captured` | 신규 소유자 / 이전 소유자(중립이면 없음), territoryId | `method: conquest｜neutral_claim` |
| 정치 | `coronation`, `grand_lord_promotion` | 해당 세력 | 없음 |
| 정치 | `vassalage_established` | 종주 / 봉신 | 없음 |
| 정치 | `vassalage_ended` | 종주 / 봉신 | `reason: independence｜rebellion` |
| 경제 | `tribute_policy_changed` | 종주 / 봉신 | `from, to` (실제 변경 시에만) |
| 세계사 | `hegemony_victory` | 승자 | `controlledTerritoryCount, defeatedFactionIds` |

기록하지 않는 것: `tribute_paid`(매시간 반복되는 소음), AI 건설/훈련 대기열, 합동 공격 파견·거부(상태 전이가 아닌 명령/결정). 세력 멸망은 별도 메카닉이 없으므로 `hegemony_victory`의 `defeatedFactionIds`로만 표현한다. 영토 "상실"은 `territory_captured.secondary`로 표현해 중복 저장하지 않는다.

## 캡처 아키텍처
스냅샷 diff 없이, 상태 전이를 일으키는 규칙 함수가 순수 함수 `appendChronicle(state, drafts)`로 직접 기록한다.
- `tickSimulation`: 도착 전투 처리 직후 `battle_resolved`, 점령 성공 시 `territory_captured` (중립 점령·적 점령 모두, 플레이어/AI 동일 경로 → 정확히 1회).
- `performCoronation`, `performGrandLordPromotion`, `establishVassalage`, `setVassalTributePolicy`, `tickAIFactions`(반란/독립으로 관계 종료), `recordHegemonyVictory`.
- 실패한 명령은 규칙 함수가 기록 전에 throw(또는 Store가 rejected 반환)하므로 아무것도 기록되지 않는다. 입력 상태는 변경하지 않는다.
- 기록은 다른 상태 필드를 읽거나 바꾸지 않으므로 게임 결과·밸런스에 영향이 없다.

## 영속성과 마이그레이션
- `GAME_STATE_SCHEMA_VERSION = 3`, `GameState.chronicle: ChronicleEvent[]` 필수.
- v2 → v3: 기존 검증 후 `chronicle: []` 추가 (과거 역사를 지어내지 않음). v1 → v2 → v3 경로도 동일하게 빈 연대기로 끝난다.
- `isGameState`가 연대기 전체(이벤트 형태, `seq === index+1`, `id`, 타임스탬프 단조성, type별 data)를 검증한다. 잘못된 연대기를 가진 상태는 직렬화 거부, 불러오기는 `corrupt`로 처리되며 기존 저장본을 덮어쓰지 않는다.
- 저장/불러오기, 내보내기/가져오기는 동일한 직렬화 경로를 사용한다.

## 용량 정책 (상한·삭제 없음)
임의 개수 상한, 조용한 삭제, 파괴적 가지치기를 두지 않는다. 이벤트는 작고(~200B) 반복 이벤트(조공 등)는 기록하지 않으므로 증가율이 낮다. 5만 건 저장 왕복·필터 테스트 포함. **한계:** 로그 전체가 단일 세이브 JSON에 포함된다. 향후 필요하면 세이브 외부로 옮기는 *비파괴* 아카이브(예: 구간을 별도 레코드로 분리하고 seq 연속성 유지)로 확장한다.

## 정렬 보장
append 순서 = 로그 순서 = `seq` 순서. 같은 타임스탬프의 이벤트는 기록된 인과 순서(전투 → 점령)를 유지한다.

## UI (`ChroniclePanel`, 패널의 "연대기" 탭)
분류 필터·세력 필터(주/부 세력 모두 포함), 인게임 시간(`N일 HH:MM`), 분류 태그, 한 줄 요약(세력 이름 및 영토 위치명 스냅샷 기반). 최신순 25건 단위 페이지와 처음/이전/다음/최신 이동으로 대용량에서도 한 페이지만 렌더링한다.

## 테스트
`scripts/phase8-chronicle.mjs` (CI: `phase8-chronicle.yml`): 전투/점령, 중립 점령·패배 시 점령 없음, AI 이벤트, 즉위/승급, 봉신 수립·정책 변경·독립·반란, 패권 승리, 실패 명령 무기록, 중복 방지, 결정론적 순서, 저장·내보내기 왕복, v1/v2 마이그레이션, 잘못된 데이터, 5만 건 규모, 기존 결과 불변. 브라우저 스모크에 연대기 패널/필터 확인 추가.
