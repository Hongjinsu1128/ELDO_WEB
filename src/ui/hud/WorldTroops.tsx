import { UNIT_DEFINITIONS, type UnitType } from "../../core";
import { ALL_FAMILY_SPECIAL_UNITS } from "../../core/balance/familyUnits";
import { useGameSnapshot, useUiState } from "../hooks/useGame";
const BASE = import.meta.env.BASE_URL;
const ICONS: Partial<Record<UnitType, string>> = { spearman: "spearman", archer: "archer", cavalry: "heavy_cavalry" };
export function WorldTroops({ settlementId }: { settlementId: string }) {
  const snapshot = useGameSnapshot();
  const { selectedId } = useUiState();
  const player = snapshot.factions.find(faction => !faction.aiControlled);
  const owned = snapshot.territories.filter(territory => territory.ownerFactionId === player?.id);
  const selected = owned.find(territory => `tile:${territory.position.x},${territory.position.y}` === selectedId);
  const settlement = owned.find(territory => territory.id === settlementId) ?? selected ?? owned.find(territory => territory.kind === "capital") ?? owned[0];
  const units = Object.entries(settlement?.combatState?.localGarrison ?? {}).filter(([, count]) => (count ?? 0) > 0).map(([id, count]) => ({ id, count: count ?? 0, name: UNIT_DEFINITIONS[id as UnitType]?.name ?? ALL_FAMILY_SPECIAL_UNITS.find(unit => unit.unitId === id)?.unitName ?? id, icon: ICONS[id as UnitType] }));
  const total = units.reduce((sum, unit) => sum + unit.count, 0);
  return <aside className="world-troops" aria-label="현재 정착지 보유 병력">
    <header><strong>보유 병력</strong><span>{total.toLocaleString("ko-KR")}</span></header>
    <small>{settlement?.id ?? "정착지 없음"} · 주둔군</small>
    {units.length === 0 ? <p>주둔 중인 병력이 없습니다.</p> : <ul>{units.map(unit => <li key={unit.id}>
      {unit.icon ? <img src={`${BASE}assets/eldoria/units/portraits/${unit.icon}.webp`} alt="" loading="lazy" /> : <span aria-hidden="true">{unit.id === "ram" ? "🪵" : unit.id === "catapult" ? "☄" : "✦"}</span>}
      <strong>{unit.count.toLocaleString("ko-KR")}</strong><span>{unit.name}</span>
    </li>)}</ul>}
  </aside>;
}
