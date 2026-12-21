import { useMemo } from "react";
import { deserializeCombatReplayRecord, type GameState } from "../../core";

const UNIT_NAMES: Record<string, string> = {
  spearman: "창병", archer: "궁병", cavalry: "기병", ram: "공성추", catapult: "투석기",
};
const ORDER_NAMES: Record<string, string> = {
  raid: "약탈", skirmish: "교전", assault: "점령 공격",
  reinforce: "지원", vassal_strike: "봉신 합동 공격",
};

interface CombatReplayPanelProps {
  snapshot: GameState;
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
            return (
              <li key={key} className="combat-replay-entry">
                <details>
                  <summary>
                    <strong>{attackerName} → {defenderName}</strong>
                    <span>{ORDER_NAMES[input.command.commandType] ?? input.command.commandType} · 승리: {winnerName}</span>
                    <span>게임 시간 {Number.isFinite(timeSeconds) ? Math.floor(timeSeconds).toLocaleString() : "?"}초 · 손실 {losses.reduce((sum, row) => sum + row.losses, 0)}명</span>
                  </summary>
                  <div className="combat-replay-details">
                    <p>결과: {result.resultCode} · 점령 가능 {result.captureEligible ? "예" : "아니오"} · 점령 적용 {result.captureApplied ? "예" : "아니오"}</p>
                    <p>공격력 {Number(result.attackPowerQ) / 1_000_000} · 방어력 {Number(result.defensePowerQ) / 1_000_000}</p>
                    <h4>병력 손실</h4>
                    {losses.length === 0 ? <p>손실 없음</p> : (
                      <ul>{losses.map((row) => (
                        <li key={row.stackId}>
                          {snapshot.factions.find((faction) => faction.id === row.ownerFactionId)?.name ?? row.ownerFactionId}
                          {" · "}{UNIT_NAMES[row.unitId] ?? row.unitId}: {row.losses}/{row.initial}명
                        </li>
                      ))}</ul>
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
