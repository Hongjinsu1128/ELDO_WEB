const ASSET_ATLAS = `${import.meta.env.BASE_URL}assets/eldoria/ui/atlases/building-resource-atlas.webp`;
import { BUILDING_DEFINITIONS, RESOURCE_DEFINITIONS, type BuildingType } from "../../core";
import { calculateSettlementEconomyRates, RESOURCE_PRODUCTION_PER_LEVEL } from "../../core";
import { useGameSnapshot } from "../hooks/useGame";

const RESOURCE_SITES: { building: BuildingType; asset: string; note: string }[] = [
  { building: "lumber_mill", asset: "lumber_mill", note: "목재 생산" },
  { building: "quarry", asset: "quarry", note: "석재 채굴" },
  { building: "iron_mine", asset: "iron_mine", note: "철광 채굴" },
  { building: "farm", asset: "farm", note: "식량 생산" },
  { building: "trading_post", asset: "trading_post", note: "자원 교환·수송" },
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
  const capital = snapshot.territories.find((territory) =>
    territory.ownerFactionId === player.id && territory.kind === "capital");
  if (!capital?.economyState || !capital.combatState) {
    return <section className="village-view"><p>수도 정착지 데이터를 불러올 수 없습니다.</p></section>;
  }
  const rates = calculateSettlementEconomyRates(snapshot, capital.id);
  const productionMultiplier = player.relicEffects.filter((effect) => effect.type === "resource_production")
    .reduce((value, effect) => value * (1 + Math.max(0, effect.value)), 1);
  const localBuildings = capital.combatState.localBuildings;
  const lumberLevel = localBuildings.lumber_mill ?? 0;
  const farmLevel = localBuildings.farm ?? 0;
  const trainedUnits = Object.values(capital.combatState.localGarrison).reduce<number>((sum, count) => sum + (count ?? 0), 0);
  const queuedUnits = capital.economyState.unitQueue.reduce((sum, entry) => sum + entry.quantity, 0);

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
              const level = localBuildings[building] ?? 0;
              const resource = BUILDING_DEFINITIONS[building].produces ?? "gold";
              const rate = building === "trading_post" ? 0 : level * (RESOURCE_PRODUCTION_PER_LEVEL[building] ?? 0) * productionMultiplier;
              return (
                <button type="button" key={building}
                  className={`village-site${selectedBuilding === building ? " is-selected" : ""}${level > 0 ? " is-developed" : ""}`}
                  onClick={() => onSelectBuilding(building)}>
                  <span className="village-site-art"><span className={`village-asset-sprite asset-${asset}`} style={{ backgroundImage: `url(${ASSET_ATLAS})` }} aria-hidden="true" /></span>
                  <span className="village-site-copy"><strong>{BUILDING_DEFINITIONS[building].name}</strong><small>{note} · Lv. {level}</small></span>
                  <span className="village-site-rate"><strong>+{number(rate)}</strong><small>{building === "trading_post" ? "교환 전용" : `${RESOURCE_DEFINITIONS[resource].name}/h`}</small></span>
                </button>
              );
            })}
          </div>
          <div className="village-production-total">
            <span>시간당 순증감 · 유지비 반영</span>
            <div>
              {(["wood", "stone", "iron", "food", "gold"] as const).map((key) => (
                <span key={key} className={rates[key] < 0 ? "is-negative" : ""}>
                  <small>{RESOURCE_DEFINITIONS[key].name}</small><strong>{rates[key] >= 0 ? "+" : ""}{number(rates[key])}</strong>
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
              const level = localBuildings[building] ?? 0;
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
    </section>
  );
}
