const ASSET_ATLAS = `${import.meta.env.BASE_URL}assets/eldoria/building-resource-atlas.webp`;
import { BUILDING_DEFINITIONS, RESOURCE_DEFINITIONS, calculateEconomyBreakdown, projectSettlements, type BuildingType } from "../../core";
import { RESOURCE_PRODUCTION_PER_LEVEL } from "../../core";
import { useGameSnapshot } from "../hooks/useGame";

const RESOURCE_SITES: { building: BuildingType; asset: string; note: string }[] = [
  { building: "lumber_mill", asset: "lumber_mill", note: "목재 생산" },
  { building: "quarry", asset: "quarry", note: "석재 채굴" },
  { building: "iron_mine", asset: "iron_mine", note: "철광 채굴" },
  { building: "farm", asset: "farm", note: "식량 생산" },
  { building: "trading_post", asset: "trading_post", note: "금화 수입" },
];

const TOWN_BUILDINGS: { building: BuildingType; asset: string; slot: string }[] = [
  { building: "barracks", asset: "barracks", slot: "barracks" },
  { building: "stable", asset: "stable", slot: "stable" },
  { building: "siege_workshop", asset: "siege_workshop", slot: "workshop" },
  { building: "wall", asset: "wall", slot: "wall" },
  { building: "legacy_hall", asset: "legacy_hall", slot: "legacy" },
];

function number(value: number): string {
  return new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 }).format(value);
}

export function VillageView({ selectedBuilding, onSelectBuilding }: {
  selectedBuilding: BuildingType;
  onSelectBuilding: (building: BuildingType) => void;
}) {
  const snapshot = useGameSnapshot();
  const player = snapshot.factions.find((faction) => !faction.aiControlled);
  if (!player) return <section className="village-view"><p>통치 세력을 찾을 수 없습니다.</p></section>;
  const economy = calculateEconomyBreakdown(snapshot)[player.id];
  const ownedSettlements = projectSettlements(snapshot).filter((settlement) => settlement.ownerFactionId === player.id);
  const productionMultiplier = player.relicEffects.filter((effect) => effect.type === "resource_production")
    .reduce((value, effect) => value * (1 + Math.max(0, effect.value)), 1);
  const lumberLevel = player.buildings?.lumber_mill ?? 0;
  const farmLevel = player.buildings?.farm ?? 0;
  const trainedUnits = Object.values(player.units).reduce<number>((sum, count) => sum + (count ?? 0), 0);
  const queuedUnits = player.queues.units.reduce((sum, entry) => sum + entry.quantity, 0);

  return (
    <section className="village-view" aria-label="마을 중심 화면">
      <div className="village-view-heading">
        <div><span className="village-eyebrow">YOUR DOMAIN · CAPITAL</span><h1>{player.name}의 영지</h1></div>
        <span className="village-population"><i /> 수도 중심지 · 대륙 개척의 시작</span>
      </div>
      <div className="village-layout">
        <section className="village-production" aria-label="생산지">
          <header><span>RESOURCE FIELDS</span><h2>생산지</h2><p>영지의 다섯 가지 기반 자원</p></header>
          <div className="village-site-list">
            {RESOURCE_SITES.map(({ building, asset, note }) => {
              const level = player.buildings?.[building] ?? 0;
              const resource = BUILDING_DEFINITIONS[building].produces!;
              const rate = level * (RESOURCE_PRODUCTION_PER_LEVEL[building] ?? 0) * productionMultiplier;
              return (
                <button type="button" key={building}
                  className={`village-site${selectedBuilding === building ? " is-selected" : ""}${level > 0 ? " is-developed" : ""}`}
                  onClick={() => onSelectBuilding(building)}>
                  <span className="village-site-art"><span className={`village-asset-sprite asset-${asset}`} style={{ backgroundImage: `url(${ASSET_ATLAS})` }} aria-hidden="true" /></span>
                  <span className="village-site-copy"><strong>{BUILDING_DEFINITIONS[building].name}</strong><small>{note} · Lv. {level}</small></span>
                  <span className="village-site-rate"><strong>+{number(rate)}</strong><small>{RESOURCE_DEFINITIONS[resource].name}/h</small></span>
                </button>
              );
            })}
          </div>
          <div className="village-production-total">
            <span>시간당 순증감 · 유지비 반영</span>
            <div>
              {(["wood", "stone", "iron", "food", "gold"] as const).map((key) => (
                <span key={key} className={economy.net[key] < 0 ? "is-negative" : ""}>
                  <small>{RESOURCE_DEFINITIONS[key].name}</small><strong>{economy.net[key] >= 0 ? "+" : ""}{number(economy.net[key])}</strong>
                </span>
              ))}
            </div>
          </div>
          <section className="village-first-steps" aria-label="첫 영지 개척 목표">
            <div className="village-steps-heading"><span>YOUR FIRST SEASON</span><strong>첫 영지 개척</strong></div>
            <button type="button" onClick={() => onSelectBuilding("lumber_mill")} className={lumberLevel > 0 ? "is-complete" : ""}>
              <i>{lumberLevel > 0 ? "✓" : "1"}</i><span><strong>벌목장 세우기</strong><small>왕국 성장의 첫 자원 확보</small></span>
            </button>
            <button type="button" onClick={() => onSelectBuilding("farm")} className={farmLevel > 0 ? "is-complete" : ""}>
              <i>{farmLevel > 0 ? "✓" : "2"}</i><span><strong>농장 일구기</strong><small>병력을 유지할 식량 기반 마련</small></span>
            </button>
            <div className={trainedUnits + queuedUnits > 0 ? "village-step-status is-complete" : "village-step-status"}>
              <i>{trainedUnits + queuedUnits > 0 ? "✓" : "3"}</i><span><strong>첫 병력 훈련</strong><small>군사 메뉴에서 창병을 훈련하세요</small></span>
            </div>
          </section>
        </section>

        <section className="village-town" aria-label="마을 건물">
          <div className="village-town-land">
            <div className="village-town-banner"><span>THE CAPITAL · EST. YEAR 01</span><strong>수도 중심 구역</strong><small>당신의 깃발이 처음 세워진 곳</small></div>
            <div className="village-castle" aria-label="수도 성채">
              <span className="village-castle-art village-asset-sprite asset-castle" style={{ backgroundImage: `url(${ASSET_ATLAS})` }} aria-hidden="true" />
              <strong>영주의 성</strong><small>왕국의 심장</small>
            </div>
            {TOWN_BUILDINGS.map(({ building, asset, slot }) => {
              const level = player.buildings?.[building] ?? 0;
              return (
                <button type="button" key={building}
                  className={`village-building village-building-${slot}${selectedBuilding === building ? " is-selected" : ""}${level > 0 ? " is-built" : ""}`}
                  onClick={() => onSelectBuilding(building)} aria-pressed={selectedBuilding === building}>
                  <span className="village-building-art"><span className={`village-asset-sprite asset-${asset}`} style={{ backgroundImage: `url(${ASSET_ATLAS})` }} aria-hidden="true" /></span>
                  <strong>{BUILDING_DEFINITIONS[building].name}</strong>
                  <small>Lv. {level === 0 ? "미건설" : level}</small>
                </button>
              );
            })}
            <div className="village-district-caption"><span>CAPITAL DISTRICT</span><strong>영주의 수도</strong></div>
          </div>
          <footer className="village-town-legend"><span>시설을 선택해 건설하고 영지를 성장시키세요.</span><span>시설 위치 고정</span></footer>
        </section>
      </div>
      <section className="village-realm-economy" aria-label="왕국 경제 현황">
        <header className="village-realm-economy-heading">
          <div><span>KINGDOM ECONOMY</span><h2>왕국 경제 장부</h2></div>
          <small>세력 공용 생산 · 병력 유지비 · 보유 재고</small>
        </header>
        <div className="village-economy-table-wrap">
          <table className="village-economy-table">
            <thead><tr><th>자원</th><th>시간당 생산</th><th>시간당 유지비</th><th>시간당 순증감</th><th>현재 보유</th></tr></thead>
            <tbody>
              {(["wood", "stone", "iron", "food", "gold"] as const).map((key) => (
                <tr key={key}>
                  <th scope="row">{RESOURCE_DEFINITIONS[key].name}</th>
                  <td>+{number(economy.production[key])}</td>
                  <td>{economy.upkeep[key] > 0 ? "-" + number(economy.upkeep[key]) : "—"}</td>
                  <td className={economy.net[key] < 0 ? "is-negative" : "is-positive"}>
                    {economy.net[key] >= 0 ? "+" : ""}{number(economy.net[key])}
                  </td>
                  <td>{number(player.resources[key])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="village-economy-note">
          스키마 v3에서는 시설과 재고가 세력 단위로 저장됩니다. 따라서 위 수치는 왕국 전체 합산이며,
          각 마을의 독립 생산량으로 해석하면 안 됩니다. 금화 생산도 현재 웹 규칙의 기존 교역소 값을 그대로 표시합니다.
        </p>
        <div className="village-settlement-status" aria-label="정착지별 데이터 상태">
          {ownedSettlements.map((settlement) => {
            const kindLabel = settlement.kind === "capital" ? "수도" : settlement.kind === "city" ? "도시" : settlement.kind === "village" ? "마을" : "폐허";
            return (
              <article key={settlement.territoryId} className={settlement.isCapital ? "is-capital" : ""}>
                <div><strong>{kindLabel}</strong><small>{settlement.territoryId}</small></div>
                <span>{settlement.isCapital
                  ? "기존 시설 " + Object.values(settlement.buildingLevels).filter((level) => (level ?? 0) > 0).length + "종 · 건설 대기열 " + settlement.buildingQueue.length + "/1"
                  : "정착지 위치만 저장 · 지역별 시설/재고 데이터 없음"}</span>
              </article>
            );
          })}
        </div>
      </section>
    </section>
  );
}
