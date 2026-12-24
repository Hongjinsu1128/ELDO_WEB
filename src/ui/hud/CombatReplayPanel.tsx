import { useMemo } from "react";
import { deserializeCombatReplayRecord, type GameState } from "../../core";
import { getHouseSpecialUnitDefinition } from "../../core/specialUnits";

const UNIT_NAMES: Record<string, string> = {
  spearman: "창병", archer: "궁병", cavalry: "기병", ram: "공성추", catapult: "투석기",
  imperial_guard: "수호병",
};
const ROLE_NAMES: Record<string, string> = {
  pike_wall: "장창 방진", longbow_pressure: "장궁 압박", shock_lancer: "충격 창기병",
  siege_ram: "공성추 선봉", bombard_engine: "폭격 공성대", shield_vanguard: "방패 선봉",
  skirmish_archer: "산개 궁수", raiding_cavalry: "약탈 기병", breach_guard: "돌파 수비대",
  field_artillery: "야전 포격대", mountain_pike: "산악 장창병", marksman: "정밀 사수",
  steppe_horse: "초원 기마궁수", siege_sapper: "공성 공병", heavy_trebuchet: "중형 투석대",
  mobile_guard: "기동 수비대", volley_hunter: "연속 사격대", cataphract: "중장 철갑기병",
};
const ORDER_NAMES: Record<string, string> = {
  raid: "약탈", skirmish: "교전", assault: "점령 공격",
  reinforce: "지원", vassal_strike: "봉신 합동 공격",
};

interface CombatReplayPanelProps {
  snapshot: GameState;
}

function unitLabel(sourceUnitId: string | undefined, combatUnitId: string): string {
  const sourceId = sourceUnitId ?? combatUnitId;
  const special = getHouseSpecialUnitDefinition(sourceId);
  if (special) {
    return `${special.houseId.replace("house_", "가문 ")} · ${ROLE_NAMES[special.role] ?? special.role}`;
  }
  return UNIT_NAMES[sourceId] ?? UNIT_NAMES[combatUnitId] ?? sourceId;
}

/** Displays only verified canonical Combat V2 replays; malformed records remain visible as warnings. */
export function CombatReplayPanel({ snapshot }: CombatReplayPanelProps) {
  const entries = useMemo(() => (snapshot.combatReplays ?? []).slice(-20).reverse().map((serialized, index) => {
    try {
      const replay = deserializeCombatReplayRecord(serialized);
      return { key: replay.battleId, replay, error: null as string | null, index };
    } catch (error) {
      return { key: `invalid-${index}`, replay: null, error: error instanceof Error ? error.message : String(error), index };
    }
  }), [snapshot.combatReplays]);

  return (
    <section className="combat-replay-panel" data-testid="combat-replay-panel">
      <h3>Combat V2 전투 보고서</h3>
      <p className="hud-muted">저장된 전투 기록 중 최근 20건을 표시합니다. 각 기록은 표시 전에 입력·결과 해시와 규칙 버전을 재검증합니다.</p>
      {entries.length === 0 ? <p className="hud-muted">저장된 Combat V2 전투 기록이 없습니다.</p> : (
        <ol className="hud-queue">
          {entries.map(({ key, replay, error }) => {
            if (!replay) return <li key={key} role="alert"><strong>검증 실패</strong><span>{error}</span></li>;
            const { input, result } = replay;
            const attackerName = snapshot.factions.find((faction) => faction.id === input.command.ownerFactionId)?.name
              ?? input.command.ownerFactionId;
            const defenderId = input.territory.ownerFactionId;
            const defenderName = defenderId
              ? snapshot.factions.find((faction) => faction.id === defenderId)?.name ?? defenderId
              : "중립 수비대";
            const winnerName = result.winnerFactionId
              ? snapshot.factions.find((faction) => faction.id === result.winnerFactionId)?.name ?? result.winnerFactionId
              : "승자 없음";
            const timeSeconds = Number(input.command.arrivalGameSecondQ) / 1_000_000;
            const losses = result.casualties.filter((row) => row.losses > 0);
            const stackById = new Map([
              ...input.attackerStacks,
              ...input.territory.localGarrison,
              ...input.fieldSupportStacks,
            ].map((stack) => [stack.stackId, stack] as const));
            const forces = [
              ...input.attackerStacks.map((stack) => ({ ...stack, side: "공격" })),
              ...input.territory.localGarrison.map((stack) => ({ ...stack, side: "수비" })),
              ...input.fieldSupportStacks.map((stack) => ({ ...stack, side: "지원" })),
            ].filter((stack) => stack.quantity > 0);
            return (
              <li key={key} className="combat-replay-entry">
                <details>
                  <summary>
                    <strong>{attackerName} → {defenderName}</strong>
                    <span>{ORDER_NAMES[input.command.commandType] ?? input.command.commandType} · 승리: {winnerName}</span>
                    <span>게임 시간 {Number.isFinite(timeSeconds) ? Math.floor(timeSeconds).toLocaleString() : "?"}초 · 손실 {losses.reduce((sum, row) => sum + row.losses, 0)}명</span>
                  </summary>
                  <div className="combat-replay-details">
                    <p>결과: {result.resultCode} · 점령 판정 {result.captureEligible ? "가능" : "불가"} · 실제 소유권 변경은 연대기 기록 기준</p>
                    <p>공격력 {Number(result.attackPowerQ) / 1_000_000} · 방어력 {Number(result.defensePowerQ) / 1_000_000}</p>
                    <h4>전투 편성 및 가문별 특수 역할</h4>
                    {forces.length === 0 ? <p>기록된 병력 없음</p> : (
                      <ul>{forces.map((stack) => (
                        <li key={stack.stackId}>
                          {stack.side} · {unitLabel(stack.sourceUnitId, stack.unitId)}: {stack.quantity.toLocaleString()}명
                        </li>
                      ))}</ul>
                    )}
                    <h4>병력 손실</h4>
                    {losses.length === 0 ? <p>손실 없음</p> : (
                      <ul>{losses.map((row) => {
                        const sourceStack = stackById.get(row.stackId);
                        return (
                          <li key={row.stackId}>
                            {snapshot.factions.find((faction) => faction.id === row.ownerFactionId)?.name ?? row.ownerFactionId}
                            {" · "}{unitLabel(sourceStack?.sourceUnitId, row.unitId)}: {row.losses}/{row.initial}명
                          </li>
                        );
                      })}</ul>
                    )}
                    <p>성벽 피해 {result.wallDamage} · 건물 피해 {result.buildingDamage}
                      {result.selectedBuildingId ? ` (${result.selectedBuildingId})` : ""}</p>
                    <p>충성도 {result.loyaltyBefore} → {result.loyaltyAfter} (피해 {result.loyaltyDamage})</p>
                    <p>약탈 자원: {Object.entries(result.lootQ).filter(([, amount]) => amount > 0n)
                      .map(([resource, amount]) => `${resource} ${Number(amount) / 1_000_000}`).join(" · ") || "없음"}</p>
                    <p className="hud-muted">규칙 {replay.rulesetVersion} · 밸런스 {replay.balanceParameterVersion} · 저장 스키마 {replay.saveSchemaVersion}</p>
                    <p className="hud-muted">입력 해시 {replay.snapshotHash}</p>
                    <p className="hud-muted">결과 해시 {replay.canonicalOutputHash}</p>
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
