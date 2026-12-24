import { useMemo, useState } from "react";
import {
  BUILDING_DEFINITIONS, BUILDING_QUEUE_RULES, UNIT_DEFINITIONS, UNIT_QUEUE_RULES, RESOURCE_TRANSPORT_RULES,
  checkCoronationEligibility, type BuildingType, type UnitType, type Command,
} from "../../core";
import { useRuntime } from "../../app/runtime/RuntimeContext";
import type { AIFactionEvent } from "../../core";
import { GovernancePanel } from "./GovernancePanel";
import { ChroniclePanel } from "./ChroniclePanel";
import { useUiState, useGameSnapshot } from "../hooks/useGame";
import { ALL_FAMILY_SPECIAL_UNITS, getImperialSpecialUnitForLegacyId } from "../../core/balance/familyUnits";
import { getSpecialUnitTrainingRule } from "../../core/specialUnits";
import { CombatReplayPanel } from "./CombatReplayPanel";

export type PanelTab = "economy" | "world" | "army" | "legacy" | "realm" | "chronicle";
const UNIT_KEYS: UnitType[] = ["spearman", "archer", "cavalry", "ram", "catapult"];
const UNIT_ART: Partial<Record<UnitType, string>> = {
  spearman: `${import.meta.env.BASE_URL}assets/eldoria/units/portraits/spearman.webp`,
  archer: "/assets/eldoria/units/portraits/archer.webp",
  cavalry: "/assets/eldoria/units/portraits/heavy_cavalry.webp",
};
const UNIT_ROLE_LABELS: Record<UnitType, string> = {
  spearman: "보병",
  archer: "원거리",
  cavalry: "기병",
  ram: "공성추",
  catapult: "투석기",
};
const RESOURCE_NAMES: Record<string, string> = { wood: "목재", stone: "석재", iron: "철광", food: "식량", gold: "금화" };

function formatAiCountdown(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  if (total <= 0) return "판단 대기";
  const minutes = Math.ceil(total / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}시간 ${minutes % 60}분` : `${minutes}분`;
}
function describeAIEvent(event: AIFactionEvent, factions: readonly { id: string; name: string }[]): string {
  const factionId = "factionId" in event ? event.factionId : event.vassalFactionId;
  const factionName = factions.find((faction) => faction.id === factionId)?.name ?? factionId;
  switch (event.kind) {
    case "ai_building_queued": return `${factionName}: ${event.buildingType} 건설 예약`;
    case "ai_training_queued": return `${factionName}: ${event.unitType} ${event.quantity}명 훈련 예약`;
    case "tribute_paid": return `${factionName}: 종주국에 공납 지급`;
    case "joint_attack_dispatched": return `${factionName}: 합동 공격 출병 · ${event.targetTerritoryId}`;
    case "joint_attack_unavailable": return `${factionName}: 합동 공격 출병 불가 · ${event.targetTerritoryId}`;
    case "vassal_strike_refused": return `${factionName}: 불만으로 합동 공격 거부`;
    case "vassal_independence": return `${factionName}: 독립 선언`;
    case "vassal_rebellion": return `${factionName}: 반란 발생`;
    case "ai_resource_transport_dispatched": return `${factionName}: ${event.resource} ${event.amount} 자원 수송 출발`;
  }
}

function formatCost(cost: Record<string, number | undefined>): string {
  return Object.entries(cost).filter(([, amount]) => (amount ?? 0) > 0)
    .map(([key, amount]) => `${RESOURCE_NAMES[key] ?? key} ${amount}`).join(" · ");
}
function formatDuration(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  return minutes > 0 ? `${minutes}분` : `${seconds}초`;
}

export function SidePanel({ activeTab, selectedBuilding, settlementId, onSettlementChange }: { activeTab: PanelTab; selectedBuilding: BuildingType; settlementId: string; onSettlementChange: (id: string) => void }) {
  const runtime = useRuntime();
  const runtimeSnapshot = runtime.state.getSnapshot();
  const { selectedId } = useUiState();
  const snapshot = useGameSnapshot();
  const buildingType = selectedBuilding;
  const [unitType, setUnitType] = useState<string>("spearman");
  const [quantity, setQuantity] = useState(5);
  const [marchUnits, setMarchUnits] = useState<Record<string, number>>({
    spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0,
  });
  const [marchOriginId, setMarchOriginId] = useState("");
  const [combatOrder, setCombatOrder] = useState<"raid" | "skirmish" | "assault">("assault");
  const [transportOriginId, setTransportOriginId] = useState("");
  const [transportDestinationId, setTransportDestinationId] = useState("");
  const [transportResource, setTransportResource] = useState<"wood" | "stone" | "iron" | "food" | "gold">("wood");
  const [transportAmount, setTransportAmount] = useState(100);
  const [activeSettlementId, setActiveSettlementId] = useState("");
  const [feedback, setFeedback] = useState("");

  const player = snapshot.factions.find((faction) => !faction.aiControlled);
  const playerId = player?.id;
  const capitalTerritory = player
    ? snapshot.territories.find((territory) => territory.ownerFactionId === player.id && territory.kind === "capital")
    : undefined;
  const ownedSettlements = player
    ? snapshot.territories.filter((territory) => territory.ownerFactionId === player.id)
    : [];
  const selectedCoordinates = selectedId?.startsWith("tile:")
    ? selectedId.slice(5).split(",").map(Number) : null;
  const selectedTerritory = selectedCoordinates?.length === 2
    ? snapshot.territories.find((territory) =>
      territory.position.x === selectedCoordinates[0] && territory.position.y === selectedCoordinates[1])
    : undefined;
  const selectedOwnedSettlement = selectedTerritory?.ownerFactionId === playerId ? selectedTerritory : undefined;
  const activeSettlement = ownedSettlements.find((territory) => territory.id === settlementId) ?? ownedSettlements.find((territory) => territory.id === activeSettlementId)
    ?? selectedOwnedSettlement ?? capitalTerritory ?? ownedSettlements[0];
  const localBuildingLevel = activeSettlement?.combatState?.localBuildings[buildingType] ?? 0;
  const localBuildingQueue = activeSettlement?.economyState?.buildingQueue ?? [];
  const localUnitQueue = activeSettlement?.economyState?.unitQueue ?? [];
  const localGarrison = activeSettlement?.combatState?.localGarrison ?? {};
  const marchOriginTerritory = ownedSettlements.find((territory) => territory.id === marchOriginId)
    ?? capitalTerritory ?? ownedSettlements[0];
  const transportOrigin = ownedSettlements.find((territory) => territory.id === transportOriginId)
    ?? capitalTerritory ?? ownedSettlements[0];
  const transportDestinations = ownedSettlements.filter((territory) => territory.id !== transportOrigin?.id);
  const transportDestination = transportDestinations.find((territory) => territory.id === transportDestinationId)
    ?? transportDestinations[0];
  const transportMarketLevel = transportOrigin?.combatState?.localBuildings.trading_post ?? 0;
  const transportMaxAmount = transportOrigin?.economyState
    ? Math.min(transportOrigin.economyState.resources[transportResource], transportMarketLevel * RESOURCE_TRANSPORT_RULES.cargoCapacityPerMarketLevel)
    : 0;
  const activeTransports = snapshot.resourceTransports ?? [];
  const availableMarchUnits: Readonly<Partial<Record<string, number>>> = marchOriginTerritory?.combatState?.localGarrison
    ?? {};
  const unlockedSpecialUnits = player ? ALL_FAMILY_SPECIAL_UNITS.filter((unit) =>
    unit.familyId.startsWith("house_")
      ? (player.legacyProgress.houseLegacyLevels[unit.familyId as keyof typeof player.legacyProgress.houseLegacyLevels] ?? 0) > 0
      : player.legacyProgress.imperialLegacyIds.some((legacyId) =>
        getImperialSpecialUnitForLegacyId(legacyId)?.unitId === unit.unitId)) : [];
  const selectedSpecialUnit = ALL_FAMILY_SPECIAL_UNITS.find((unit) => unit.unitId === unitType);
  const trainingRule = UNIT_QUEUE_RULES[unitType as UnitType] ?? getSpecialUnitTrainingRule(unitType);
  const trainingUnitName = UNIT_DEFINITIONS[unitType as UnitType]?.name ?? selectedSpecialUnit?.unitName ?? unitType;
  const trainingBuilding: BuildingType = selectedSpecialUnit ? "legacy_hall"
    : unitType === "cavalry" ? "stable"
      : unitType === "ram" || unitType === "catapult" ? "siege_workshop" : "barracks";
  const trainingBuildingReady = (activeSettlement?.combatState?.localBuildings[trainingBuilding] ?? 0) > 0;
  const maxTrainable = activeSettlement?.economyState && trainingBuildingReady && trainingRule
    ? Math.max(0, Math.min(...Object.entries(trainingRule.cost).map(([resource, amount]) =>
      Math.floor(activeSettlement.economyState!.resources[resource as keyof typeof activeSettlement.economyState.resources] / (amount ?? 1)))))
    : 0;
  const trainingQuantity = maxTrainable > 0 ? Math.max(1, Math.min(quantity, maxTrainable)) : 0;
  const selectedTileText = selectedCoordinates
    ? `좌표 ${selectedCoordinates[0]}, ${selectedCoordinates[1]}`
    : "지도에서 타일을 선택하세요.";
  const coronation = useMemo(() => {
    if (!player || player.isKing) return null;
    try { return checkCoronationEligibility(snapshot, player.id); } catch { return null; }
  }, [snapshot, player]);

  const runCommand = (command: Command, success: string) => {
    const core = runtime.state.getSnapshot().core;
    if (!core) return;
    const result = core.dispatch(command);
    setFeedback(result.ok ? success : result.detail ?? "명령을 처리하지 못했습니다.");
  };

  const submitBuilding = () => {
    if (!playerId || !player) return;
    if (!activeSettlement) { setFeedback("관리할 정착지를 선택하세요."); return; }
    const queueId = `ui-building-${playerId}-${activeSettlement.id}-${buildingType}-${Math.floor(snapshot.elapsedSeconds)}-${localBuildingQueue.length}`;
    runCommand({ type: "EnqueueBuilding", factionId: playerId, buildingType, queueId, settlementId: activeSettlement.id }, `${activeSettlement.id}: ${BUILDING_DEFINITIONS[buildingType].name} 건설을 예약했습니다.`);
  };
  const submitTraining = () => {
    if (!playerId || !activeSettlement) { setFeedback("훈련할 정착지를 선택하세요."); return; }
    const queueId = `ui-training-${playerId}-${activeSettlement.id}-${unitType}-${Math.floor(snapshot.elapsedSeconds)}-${localUnitQueue.length}`;
    runCommand({ type: "EnqueueUnitTraining", factionId: playerId, unitType, quantity: trainingQuantity, queueId, settlementId: activeSettlement.id }, `${activeSettlement.id}: ${trainingUnitName} ${trainingQuantity}명 훈련을 시작했습니다.`);
  };
  const submitTransport = () => {
    if (!playerId || !transportOrigin || !transportDestination) {
      setFeedback("수송할 출발지와 도착 정착지를 모두 선택하세요.");
      return;
    }
    if (transportMarketLevel < 1) {
      setFeedback("출발 정착지에 시장을 먼저 건설해야 합니다.");
      return;
    }
    const amount = Math.max(0, Math.floor(transportAmount));
    if (amount < 1 || amount > transportMaxAmount) {
      setFeedback(`수송 가능 수량은 1~${transportMaxAmount}입니다.`);
      return;
    }
    const transportId = `ui-convoy-${playerId}-${transportOrigin.id}-${transportDestination.id}-${Math.floor(snapshot.elapsedSeconds)}-${activeTransports.length}`;
    runCommand({
      type: "DispatchResourceTransport",
      factionId: playerId,
      originSettlementId: transportOrigin.id,
      destinationSettlementId: transportDestination.id,
      cargo: { [transportResource]: amount },
      transportId,
    }, `${transportOrigin.id}에서 ${transportDestination.id}(으)로 ${RESOURCE_NAMES[transportResource]} ${amount} 수송을 시작했습니다.`);
  };

  const submitMarch = () => {
    if (!playerId || !selectedTerritory || !marchOriginTerritory) return;
    if (selectedTerritory.ownerFactionId === playerId) { setFeedback("아군 거점에는 공격 출정을 할 수 없습니다."); return; }
    const total = Object.values(marchUnits).reduce((sum, value) => sum + value, 0);
    if (total < 1) { setFeedback("출정할 병력을 1명 이상 지정하세요."); return; }
    const marchId = `ui-march-${playerId}-${selectedTerritory.id}-${Math.floor(snapshot.elapsedSeconds)}-${snapshot.marches.length}`;
    runCommand({ type: "DispatchMarch", factionId: playerId, targetTerritoryId: selectedTerritory.id,
      originTerritoryId: marchOriginTerritory.id, combatOrder, units: marchUnits, marchId },
      `${selectedTerritory.id} 방향으로 ${combatOrder.toUpperCase()} 출정했습니다.`);
  };

  if (!player) return <aside className="hud-side"><h2>세력 정보 없음</h2></aside>;

  return (
    <aside className="hud-side">
      <div className="hud-side-heading">
        <div><span className="hud-eyebrow">왕국 관리</span><h2>{player.name}{player.isKing ? " · 왕국" : ""}</h2></div>
        <span className="hud-territory-count">{snapshot.territories.filter((item) => item.ownerFactionId === player.id).length} 거점</span>
      </div>
      <div className="hud-panel-content">
        {activeTab === "economy" && (
          <section>
            <h3>건물 건설</h3>
            <label className="hud-field">관리 정착지
              <select value={activeSettlement?.id ?? ""} onChange={(event) => onSettlementChange(event.target.value)}>
                {ownedSettlements.map((territory) => <option key={territory.id} value={territory.id}>
                  {territory.id} · {territory.kind === "capital" ? "수도" : territory.kind === "city" ? "도시" : "마을"}
                </option>)}
              </select>
            </label>
            <p className="hud-building-focus">{activeSettlement?.id ?? "정착지 없음"} · {BUILDING_DEFINITIONS[buildingType].name} Lv.{localBuildingLevel}</p>
            <p className="hud-cost">{formatCost(BUILDING_QUEUE_RULES[buildingType](localBuildingLevel + 1).cost)}</p>
            <p className="hud-muted">예상 건설 시간 {formatDuration(BUILDING_QUEUE_RULES[buildingType](localBuildingLevel + 1).durationSeconds)} · 정착지별 건설 1개 대기열</p>
            <button type="button" className="hud-primary" onClick={submitBuilding} disabled={!activeSettlement}>{localBuildingLevel > 0 ? "레벨 업그레이드 예약" : "건설 대기열 추가"}</button>
            <h3>건설 대기열</h3>
            {localBuildingQueue.length === 0 ? <p className="hud-muted">이 정착지에 진행 중인 건설이 없습니다.</p> : (
              <ul className="hud-queue">{localBuildingQueue.map((entry) => <li key={entry.id}>
                <strong>{BUILDING_DEFINITIONS[entry.buildingType].name} Lv.{entry.targetLevel}</strong>
                <span>{formatDuration(entry.remainingSeconds)} 남음</span>
              </li>)}</ul>
            )}
            <h3>정착지 간 자원 수송</h3>
            <p className="hud-muted">출발지 시장 레벨당 총 {RESOURCE_TRANSPORT_RULES.cargoCapacityPerMarketLevel} 자원을 운반합니다. 이동 중 자원은 목적지 창고 공간을 예약합니다.</p>
            <label className="hud-field">출발 정착지
              <select value={transportOrigin?.id ?? ""} onChange={(event) => setTransportOriginId(event.target.value)}>
                {ownedSettlements.map((territory) => <option key={territory.id} value={territory.id}>
                  {territory.id} · 시장 Lv.{territory.combatState?.localBuildings.trading_post ?? 0}
                </option>)}
              </select>
            </label>
            <label className="hud-field">도착 정착지
              <select value={transportDestination?.id ?? ""} onChange={(event) => setTransportDestinationId(event.target.value)}
                disabled={transportDestinations.length === 0}>
                {transportDestinations.map((territory) => <option key={territory.id} value={territory.id}>{territory.id}</option>)}
              </select>
            </label>
            <label className="hud-field">수송 자원
              <select value={transportResource} onChange={(event) => setTransportResource(event.target.value as typeof transportResource)}>
                <option value="wood">목재</option><option value="stone">석재</option><option value="iron">철광</option>
                <option value="food">식량</option><option value="gold">금화</option>
              </select>
            </label>
            <label className="hud-field">수송 수량 (최대 {transportMaxAmount})
              <input type="number" min="1" max={transportMaxAmount} value={transportAmount}
                disabled={!transportOrigin || transportMarketLevel < 1 || transportMaxAmount < 1}
                onChange={(event) => setTransportAmount(Math.max(1, Math.floor(Number(event.target.value) || 1)))} />
            </label>
            <p className="hud-muted">출발지 보유 {transportOrigin?.economyState?.resources[transportResource] ?? 0} · 시장 적재 한도 {transportMarketLevel * RESOURCE_TRANSPORT_RULES.cargoCapacityPerMarketLevel}</p>
            <button type="button" className="hud-primary"
              disabled={!transportOrigin || !transportDestination || transportMarketLevel < 1 || transportMaxAmount < 1}
              onClick={submitTransport}>자원 수송 출발</button>
            <h4>진행 중인 수송대</h4>
            {activeTransports.length === 0 ? <p className="hud-muted">이동 중인 자원 수송대가 없습니다.</p> : (
              <ul className="hud-queue">{activeTransports.map((transport) => <li key={transport.id}>
                <strong>{transport.originSettlementId} → {transport.destinationSettlementId}</strong>
                <span>{transport.status === "outbound" ? "목적지로 이동" : "출발지로 귀환"} · {formatDuration(transport.remainingSeconds)}</span>
                <span>{Object.entries(transport.cargo).filter(([, amount]) => amount > 0)
                  .map(([resource, amount]) => `${RESOURCE_NAMES[resource] ?? resource} ${amount}`).join(" · ")}</span>
              </li>)}</ul>
            )}
          </section>
        )}
        {activeTab === "world" && (
          <section><h3>세계 지도</h3><p className="hud-muted">중앙 지도에서 영토를 선택하면 소유 세력과 출정 정보를 확인할 수 있습니다.</p></section>
        )}
        {activeTab === "army" && (
          <section>
            <h3>병력 훈련</h3>
            <label className="hud-field">훈련 정착지
              <select value={activeSettlement?.id ?? ""} onChange={(event) => setActiveSettlementId(event.target.value)}>
                {ownedSettlements.map((territory) => <option key={territory.id} value={territory.id}>
                  {territory.id} · {territory.kind === "capital" ? "수도" : territory.kind === "city" ? "도시" : "마을"}
                </option>)}
              </select>
            </label>
            <p className="hud-muted">훈련은 선택한 정착지의 시설·자원·주둔군에 적용됩니다.</p>
            <div className="army-unit-grid" aria-label="훈련할 병종 선택">
              {UNIT_KEYS.map((id) => (
                <button type="button" key={id} className={`army-unit-card ${unitType === id ? "is-selected" : ""}`}
                  aria-pressed={unitType === id} onClick={() => setUnitType(id)}>
                  <span className="army-unit-art">
                    {UNIT_ART[id] ? <img src={UNIT_ART[id]} alt="" loading="lazy" /> : <span className="army-unit-placeholder" aria-hidden="true">{id === "ram" ? "🪵" : "☄"}</span>}
                  </span>
                  <span className="army-unit-card-copy">
                    <strong>{UNIT_DEFINITIONS[id].name}</strong>
                    <small>{UNIT_ROLE_LABELS[id]}</small>
                  </span>
                </button>
              ))}
              {unlockedSpecialUnits.map((unit) => (
                <button type="button" key={unit.unitId} className={`army-unit-card ${unitType === unit.unitId ? "is-selected" : ""}`}
                  aria-pressed={unitType === unit.unitId} onClick={() => setUnitType(unit.unitId)}>
                  <span className="army-unit-art"><span className="army-unit-placeholder" aria-hidden="true">✦</span></span>
                  <span className="army-unit-card-copy"><strong>{unit.unitName}</strong><small>{unit.familyName} · {unit.role}</small></span>
                </button>
              ))}
            </div>
            <div className="army-training-selection">
              <strong>{trainingUnitName} 훈련</strong>
              <span>현재 보유 {localGarrison[unitType] ?? 0}</span>
            </div>
            <label className="hud-field">훈련 수량
              <input type="number" min="1" max={maxTrainable} value={trainingQuantity || ""} disabled={maxTrainable === 0}
                onChange={(event) => setQuantity(Math.max(1, Math.floor(Number(event.target.value) || 1)))} />
            </label>
            <p className="hud-muted">현재 정착지 자원 기준 최대 모집 가능 {maxTrainable}명 · 필요 시설 {BUILDING_DEFINITIONS[trainingBuilding].name}</p>
            <p className="hud-cost">{formatCost(Object.fromEntries(Object.entries(trainingRule?.cost ?? {}).map(([key, value]) => [key, (value ?? 0) * trainingQuantity])) as Record<string, number>)}</p>
            <p className="hud-muted">예상 훈련 시간 {formatDuration((trainingRule?.durationSeconds ?? 0) * trainingQuantity)} · 병종별 건물 및 유산 해금 조건 적용</p>
            <button type="button" className="hud-primary" onClick={submitTraining} disabled={maxTrainable === 0 || !activeSettlement || !trainingRule}>훈련 시작</button>
            <h3>보유 병력</h3>
            <ul className="hud-stat-list army-owned-list">{UNIT_KEYS.map((id) => <li key={id}>
              <span className="army-owned-unit">
                {UNIT_ART[id] ? <img src={UNIT_ART[id]} alt="" loading="lazy" /> : <span className="army-owned-placeholder" aria-hidden="true">⚒</span>}
                <span>{UNIT_DEFINITIONS[id].name}</span>
              </span>
              <strong>{localGarrison[id] ?? 0}</strong>
            </li>)}{unlockedSpecialUnits.filter((unit) => (localGarrison[unit.unitId] ?? 0) > 0).map((unit) => <li key={unit.unitId}>
              <span className="army-owned-unit"><span className="army-owned-placeholder" aria-hidden="true">✦</span><span>{unit.unitName}</span></span>
              <strong>{localGarrison[unit.unitId] ?? 0}</strong>
            </li>)}</ul>
            <h3>훈련 대기열</h3>
            {localUnitQueue.length === 0 ? <p className="hud-muted">이 정착지에 진행 중인 훈련이 없습니다.</p> : (
              <ul className="hud-queue">{localUnitQueue.map((entry) => <li key={entry.id}>
                <strong>{UNIT_DEFINITIONS[entry.unitType as UnitType]?.name ?? ALL_FAMILY_SPECIAL_UNITS.find((unit) => unit.unitId === entry.unitType)?.unitName ?? entry.unitType} × {entry.quantity}</strong>
                <span>{formatDuration(entry.remainingSeconds)} 남음</span>
              </li>)}</ul>
            )}
            <h3>선택 거점 출정</h3>
            <label className="hud-field">출발 정착지
              <select value={marchOriginTerritory?.id ?? ""} onChange={(event) => {
                setMarchOriginId(event.target.value);
                setMarchUnits({ spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0, ...Object.fromEntries(unlockedSpecialUnits.map((unit) => [unit.unitId, 0])) });
              }}>
                {ownedSettlements.map((territory) => <option key={territory.id} value={territory.id}>
                  {territory.id} · {territory.kind === "capital" ? "수도" : territory.kind === "city" ? "도시" : "마을"}
                </option>)}
              </select>
            </label>
            <p className="hud-muted">{selectedTileText} {selectedTerritory ? `· ${selectedTerritory.id}` : ""}</p>
            {selectedTerritory && <p className="hud-muted">목표 소유: {snapshot.factions.find((f) => f.id === selectedTerritory.ownerFactionId)?.name ?? "중립"}</p>}
            <label className="hud-field">출정 명령
              <select value={combatOrder} onChange={(event) => setCombatOrder(event.target.value as "raid" | "skirmish" | "assault")}>
                <option value="raid">약탈 (RAID)</option>
                <option value="skirmish">교전 (SKIRMISH)</option>
                <option value="assault">점령 공격 (ASSAULT)</option>
              </select>
            </label>
            {UNIT_KEYS.map((id) => <label className="hud-number-row" key={id}>
              <span>{UNIT_DEFINITIONS[id].name} (출발 거점 {availableMarchUnits[id] ?? 0})</span>
              <input type="number" min="0" max={availableMarchUnits[id] ?? 0} value={marchUnits[id]}
                onChange={(event) => setMarchUnits((current) => ({ ...current,
                  [id]: Math.max(0, Math.min(availableMarchUnits[id] ?? 0, Number(event.target.value) || 0)) }))} />
            </label>)}
            {unlockedSpecialUnits.map((unit) => <label className="hud-number-row" key={unit.unitId}>
              <span>{unit.unitName} (출발 거점 {availableMarchUnits[unit.unitId] ?? 0})</span>
              <input type="number" min="0" max={availableMarchUnits[unit.unitId] ?? 0} value={marchUnits[unit.unitId] ?? 0}
                onChange={(event) => setMarchUnits((current) => ({ ...current,
                  [unit.unitId]: Math.max(0, Math.min(availableMarchUnits[unit.unitId] ?? 0, Number(event.target.value) || 0)) }))} />
            </label>)}
            <button type="button" className="hud-primary"
              disabled={!selectedTerritory || !marchOriginTerritory || selectedTerritory.ownerFactionId === playerId}
              onClick={submitMarch}>선택 정착지에서 출정</button>
          </section>
        )}
        {activeTab === "legacy" && (
          <section>
            <h3>가문 유산</h3>
            <p className="hud-muted">계승한 유산은 Core 상태의 해금 단계 기준으로 표시합니다.</p>
            {Object.entries(player.legacyProgress.houseLegacyLevels).filter(([, level]) => (level ?? 0) > 0).length === 0
              ? <p className="hud-muted">계승한 가문 유산이 없습니다.</p>
              : <ul className="hud-queue">{Object.entries(player.legacyProgress.houseLegacyLevels).filter(([, level]) => (level ?? 0) > 0).map(([id, level]) =>
                <li key={id}><strong>{id.replace("house_", "가문 ")}</strong><span>정예화 Lv.{level}</span></li>)}</ul>}
            <h3>황실 유산</h3>
            {player.legacyProgress.imperialLegacyIds.length === 0 ? <p className="hud-muted">계승한 황실 유산이 없습니다.</p> :
              <ul className="hud-queue">{player.legacyProgress.imperialLegacyIds.map((id) => <li key={id}><strong>{id}</strong></li>)}</ul>}
            <h3>황실 유물 효과</h3>
            {player.relicEffects.length === 0 ? <p className="hud-muted">활성화된 유물 효과가 없습니다.</p> :
              <ul className="hud-queue">{player.relicEffects.map((effect, index) => <li key={`${effect.type}-${index}`}><strong>{effect.type}</strong><span>{effect.value}</span></li>)}</ul>}
          </section>
        )}
        {activeTab === "realm" && (
          <section>
            <h3>왕 즉위</h3>
            {player.isKing ? <p className="hud-success">왕위에 올랐습니다.</p> : coronation ? (
              <>
                <p className="hud-muted">CORE SPEC v1.0 기준 즉위 요건</p>
                <ul className="hud-requirements">
                  {Object.entries(coronation.requirements).map(([key, requirement]) => {
                    const labels: Record<string, string> = { settlements: "거점", regionsControlled: "통제 권역", prestige: "명성", houseLegacies: "가문 유산", imperialLegacies: "황실 유산" };
                    return <li key={key}><span>{labels[key] ?? key}</span><strong className={requirement.met ? "is-met" : ""}>{String(requirement.current)} / {String(requirement.required)}</strong></li>;
                  })}
                </ul>
                <button type="button" className="hud-primary" disabled={!coronation.eligible}
                  onClick={() => runCommand({ type: "Coronate", factionId: player.id }, "즉위 의식이 완료되었습니다.")}>즉위 의식 진행</button>
              </>
            ) : <p className="hud-muted">즉위 조건을 계산할 수 없습니다.</p>}
            <GovernancePanel player={player} snapshot={snapshot} selectedTerritory={selectedTerritory} runCommand={runCommand} />
          </section>
        )}
        {activeTab === "chronicle" && (
          <section>
            <ChroniclePanel snapshot={snapshot} />
            <CombatReplayPanel snapshot={snapshot} />
            <h3>전투 및 행군 기록</h3>
            {snapshot.victory && <div className="hud-victory"><strong>패권 정복 달성</strong><span>승리 세력: {snapshot.victory.winnerFactionId}</span><span>점령 거점: {snapshot.victory.summary.controlledTerritoryCount}</span></div>}
            <h4>진행 중인 행군</h4>
            {snapshot.marches.length === 0 ? <p className="hud-muted">진행 중인 행군이 없습니다.</p> :
              <ul className="hud-queue">{snapshot.marches.map((march) => <li key={march.id}>
                <strong>{snapshot.factions.find((f) => f.id === march.factionId)?.name ?? march.factionId}</strong>
                <span>{march.status === "outbound" ? "진격 중" : "귀환 중"} · {formatDuration(march.remainingSeconds)}</span>

              </li>)}</ul>}
            <h4>AI 세력 현황</h4>
            {snapshot.factions.filter((faction) => faction.aiControlled).length === 0
              ? <p className="hud-muted">활성화된 AI 세력이 없습니다.</p>
              : <ul className="hud-queue ai-faction-status">
                {snapshot.factions.filter((faction) => faction.aiControlled).map((faction) => {
                  const factionSettlements = snapshot.territories.filter((territory) => territory.ownerFactionId === faction.id);
                  const owned = factionSettlements.length;
                  const army = factionSettlements.reduce((sum, territory) => sum
                    + Object.values(territory.combatState?.localGarrison ?? {}).reduce<number>((total, count) => total + (count ?? 0), 0), 0);
                  const buildingQueueCount = factionSettlements.reduce((sum, territory) => sum + (territory.economyState?.buildingQueue.length ?? 0), 0);
                  const unitQueueCount = factionSettlements.reduce((sum, territory) => sum + (territory.economyState?.unitQueue.length ?? 0), 0);
                  const activeMarches = snapshot.marches.filter((march) => march.factionId === faction.id);
                  return (
                    <li key={faction.id}>
                      <strong>{faction.name}</strong>
                      <span>거점 {owned} · 병력 {army} · 진행 행군 {activeMarches.length}</span>
                      <span>건설 대기 {buildingQueueCount} · 훈련 대기 {unitQueueCount}</span>
                      <span>다음 판단: {faction.nextAiDecisionAt === undefined
                        ? "예약 없음" : formatAiCountdown(faction.nextAiDecisionAt - snapshot.elapsedSeconds)}</span>
                    </li>
                  );
                })}
              </ul>}
            <h4>최근 AI 행동 (현재 세션)</h4>
            {runtimeSnapshot.vassalEvents.length === 0
              ? <p className="hud-muted">이번 세션에 기록된 AI 행동이 없습니다.</p>
              : <ul className="hud-queue ai-faction-events">
                {runtimeSnapshot.vassalEvents.slice(-12).reverse().map((event, index) => (
                  <li key={`${event.kind}-${index}`}>{describeAIEvent(event, snapshot.factions)}</li>
                ))}
              </ul>}
            <h4>최근 전투 알림</h4>
            {runtime.state.getSnapshot().battleHistory.length === 0 ? <p className="hud-muted">새로운 전투 알림이 없습니다.</p> :
              <ul className="hud-queue">{runtime.state.getSnapshot().battleHistory.slice(-20).map((event) => <li key={event.marchId}>
                <strong>{event.territoryId}</strong><span>{event.winner === "attacker" ? "공격군 승리" : "방어군 승리"}{event.captured ? " · 점령" : ""} · 손실 {event.attackerLosses} / {event.defenderLosses}</span>
              </li>)}</ul>}
          </section>
        )}
      </div>
      {feedback && <p className="hud-feedback" role="status" aria-live="polite">{feedback}</p>}
      <div className="hud-selection-footer">
        <span>{selectedTileText}</span>
        <button type="button" onClick={() => { runtime.ui.set({ selectedId: null }); setFeedback(""); }}>선택 해제</button>
      </div>
    </aside>
  );
}
