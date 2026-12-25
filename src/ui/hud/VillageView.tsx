import { useState } from "react";
const ASSET_ATLAS = `${import.meta.env.BASE_URL}assets/eldoria/ui/atlases/building-resource-atlas.webp`;
import { BUILDING_DEFINITIONS, RESOURCE_DEFINITIONS, type BuildingType } from "../../core";
import { calculateSettlementEconomyRates, RESOURCE_PRODUCTION_PER_LEVEL } from "../../core";
import { useGameSnapshot, useUiState } from "../hooks/useGame";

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

export function VillageView({ selectedBuilding, onSelectBuilding, settlementId }: {
  selectedBuilding: BuildingType;
  onSelectBuilding: (building: BuildingType) => void;
  settlementId: string;
}) {
  const [district, setDistrict] = useState<"fields" | "town">("fields");
  const snapshot = useGameSnapshot();
  const { selectedId } = useUiState();
  const player = snapshot.factions.find((faction) => !faction.aiControlled);
  if (!player) return <section className="village-view"><p>통치 세력을 찾을 수 없습니다.</p></section>;
  const capital = snapshot.territories.find((territory) =>
    territory.ownerFactionId === player.id && territory.kind === "capital");
  const selectedCoordinates = selectedId?.startsWith("tile:")
    ? selectedId.slice(5).split(",").map(Number) : null;
  const selectedTerritory = selectedCoordinates?.length === 2
    ? snapshot.territories.find((territory) =>
      territory.position.x === selectedCoordinates[0] && territory.position.y === selectedCoordinates[1])
    : undefined;
  const activeSettlement = snapshot.territories.find((territory) => territory.id === settlementId && territory.ownerFactionId === player.id) ?? (selectedTerritory?.ownerFactionId === player.id ? selectedTerritory : capital);
  if (!activeSettlement?.economyState || !activeSettlement.combatState) {
    return <section className="village-view"><p>정착지 데이터를 불러올 수 없습니다.</p></section>;
  }
  const isCapital = activeSettlement.kind === "capital";
  const settlementLabel = isCapital ? "수도" : activeSettlement.kind === "city" ? "도시" : "마을";
  const rates = calculateSettlementEconomyRates(snapshot, activeSettlement.id);
  const productionMultiplier = player.relicEffects.filter((effect) => effect.type === "resource_production")
    .reduce((value, effect) => value * (1 + Math.max(0, effect.value)), 1);
  const localBuildings = activeSettlement.combatState.localBuildings;
  const selectedResourceSite = RESOURCE_SITES.find(site => site.building === selectedBuilding);
  const selectedResourceLevel = localBuildings[selectedBuilding] ?? 0;
  const selectedResourceQueue = activeSettlement.economyState.buildingQueue.find(entry => entry.buildingType === selectedBuilding);
  const lumberLevel = localBuildings.lumber_mill ?? 0;
  const farmLevel = localBuildings.farm ?? 0;
  const trainedUnits = Object.values(activeSettlement.combatState.localGarrison).reduce<number>((sum, count) => sum + (count ?? 0), 0);
  const queuedUnits = activeSettlement.economyState.unitQueue.reduce((sum, entry) => sum + entry.quantity, 0);

  return (
    <section className="village-view" aria-label="마을 중심 화면">
      <div className="village-view-heading">
        <div><span className="village-eyebrow">YOUR DOMAIN · {isCapital ? "CAPITAL" : "SETTLEMENT"}</span><h1>{player.name}의 {settlementLabel}</h1></div>
        <span className="village-population"><i /> {settlementLabel} 관리 · {activeSettlement.id}</span>
      </div>
      <nav className="village-district-tabs" aria-label="마을 구역"><button type="button" className={district === "fields" ? "is-active" : ""} onClick={() => setDistrict("fields")}>자원 생산지</button><button type="button" className={district === "town" ? "is-active" : ""} onClick={() => setDistrict("town")}>마을 중심</button></nav>
      <div className={`village-layout village-layout-${district}`}>
        <section className="village-production" aria-label="생산지" hidden={district !== "fields"}>
          <header><span>RESOURCE FIELDS</span><h2>생산지</h2><p>영지의 다섯 가지 기반 자원</p></header>
          <div className="village-resource-land" aria-label="자원 생산지 지도">
            <div className="village-resource-landscape" aria-hidden="true"><span className="village-resource-ridge" /><span className="village-resource-river" /><span className="village-resource-center"><span className="village-asset-sprite asset-castle" style={{ backgroundImage: `url(${ASSET_ATLAS})` }} /></span></div>
            {RESOURCE_SITES.map(({ building, asset, note }) => {
              const level = localBuildings[building] ?? 0;
              return <button type="button" key={building} className={`village-field-node field-${building}${selectedBuilding === building ? " is-selected" : ""}`} onClick={() => onSelectBuilding(building)} aria-label={`${BUILDING_DEFINITIONS[building].name} 레벨 ${level}, ${note}`} aria-pressed={selectedBuilding === building}><span className={`village-asset-sprite asset-${asset}`} style={{ backgroundImage: `url(${ASSET_ATLAS})` }} aria-hidden="true" /><span className="village-field-level">{level}</span><span className="village-field-label">{BUILDING_DEFINITIONS[building].name}</span></button>;
            })}
          </div>
          {selectedResourceSite && <section className="village-field-detail" aria-label="선택한 생산지 정보">
            <div><strong>{BUILDING_DEFINITIONS[selectedResourceSite.building].name}</strong><small>{selectedResourceSite.note} · 현재 레벨 {selectedResourceLevel}</small></div>
            <span>{selectedResourceSite.building === "trading_post" ? "교환·수송 전용" : `생산 +${number(selectedResourceLevel * (RESOURCE_PRODUCTION_PER_LEVEL[selectedResourceSite.building] ?? 0) * productionMultiplier)}/시간`}</span>
            {selectedResourceQueue && <small>건설 중 · {Math.floor(selectedResourceQueue.remainingSeconds / 60)}분 {Math.ceil(selectedResourceQueue.remainingSeconds % 60)}초 남음</small>}
          </section>}
          <div className="village-site-list village-storage-list">
            {(["warehouse", "granary"] as const).map((building) => {
              const level = localBuildings[building] ?? 0;
              const capacity = building === "granary" ? activeSettlement.economyState.storageCapacity.food : activeSettlement.economyState.storageCapacity.wood;
              return <button type="button" key={building}
                className={`village-site${selectedBuilding === building ? " is-selected" : ""}${level > 0 ? " is-developed" : ""}`}
                onClick={() => onSelectBuilding(building)} aria-pressed={selectedBuilding === building}>
                <span className="village-site-art" aria-hidden="true">{building === "warehouse" ? "▣" : "▤"}</span>
                <span className="village-site-copy"><strong>{BUILDING_DEFINITIONS[building].name}</strong><small>{building === "warehouse" ? "목재·석재·철" : "식량"} 저장 · Lv. {level}</small></span>
                <span className="village-site-rate"><strong>{number(capacity ?? 0)}</strong><small>저장 한도</small></span>
              </button>;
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
          <section className="village-first-steps" aria-label="첫 영지 개척 목표" hidden>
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

        <section className="village-town" aria-label="마을 건물" hidden={district !== "town"}>
          <div className="village-town-land">
            <div className="village-town-banner"><span>{isCapital ? "THE CAPITAL" : "SETTLEMENT DISTRICT"}</span><strong>{settlementLabel} 중심 구역</strong><small>{activeSettlement.id}</small></div>
            <div className="village-castle" aria-label={isCapital ? "수도 성채" : "정착지 중심 건물"}>
              <span className="village-castle-art village-asset-sprite asset-castle" style={{ backgroundImage: `url(${ASSET_ATLAS})` }} aria-hidden="true" />
              <strong>{isCapital ? "영주의 성" : "마을 중심 건물"}</strong><small>{isCapital ? "왕국의 심장" : "정착지 중심"}</small>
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
            <div className="village-district-caption"><span>{isCapital ? "CAPITAL DISTRICT" : "SETTLEMENT DISTRICT"}</span><strong>{activeSettlement.id}</strong></div>
          </div>
          <footer className="village-town-legend"><span>시설을 선택해 건설 정보를 확인하세요.</span></footer>
        </section>
      </div>
      <section className="village-construction-queue" aria-label="건설 대기열"><strong>건설 대기열</strong>{activeSettlement.economyState.buildingQueue.length === 0 ? <span>진행 중인 건설 없음</span> : activeSettlement.economyState.buildingQueue.map(entry => <span key={entry.id}>{BUILDING_DEFINITIONS[entry.buildingType].name} Lv.{entry.targetLevel} · {Math.ceil(entry.remainingSeconds / 60)}분</span>)}</section>
    </section>
  );
}
