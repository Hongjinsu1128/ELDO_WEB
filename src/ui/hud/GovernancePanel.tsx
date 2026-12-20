import { useMemo } from "react";
import {
  checkGrandLordPromotionEligibility,
  getVassalPolicy,
  getVassalState,
  calculateVassalAcceptanceScore,
  AI_FACTION_RULES,
  queryChronicle,
  describeChronicleEvent,
  formatChronicleTime,
  RANK_GOVERNANCE_RULES,
  VASSAL_POLICY_RULES,
  type AIFactionEvent,
  type Command,
  type FactionGameState,
  type GameState,
  type TributePolicy,
  type TerritoryState,
} from "../../core";
import { useRuntime } from "../../app/runtime/RuntimeContext";
import { useStoreSnapshot } from "../hooks/useStoreSnapshot";

interface GovernancePanelProps {
  player: FactionGameState;
  snapshot: GameState;
  selectedTerritory?: TerritoryState;
  runCommand: (command: Command, success: string) => void;
}

const RANK_LABELS = { lord: "영주", grand_lord: "대영주", king: "왕" } as const;
const POLICY_LABELS: Record<TributePolicy, string> = {
  generous: "관대",
  standard: "표준",
  harsh: "강압",
};

function formatGameCountdown(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  if (total <= 0) return "정산 대기";
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours > 0 ? `${hours}시간 ${minutes}분` : `${minutes}분`;
}

function describeEvent(event: AIFactionEvent, factions: readonly FactionGameState[]): string | null {
  const vassalName = factions.find((faction) => faction.id === ("vassalFactionId" in event ? event.vassalFactionId : ""))?.name
    ?? ("vassalFactionId" in event ? event.vassalFactionId : "봉신");
  switch (event.kind) {
    case "joint_attack_dispatched": return `${vassalName}: 합동 공격군 출병 · ${event.targetTerritoryId}`;
    case "joint_attack_unavailable": return `${vassalName}: 합동 공격 출병 불가 · ${event.targetTerritoryId}`;
    case "vassal_strike_refused": return `${vassalName}: 불만으로 파병 명령 거부 · ${event.targetTerritoryId}`;
    case "vassal_independence": return `${vassalName}: 독립 · 불만도 ${event.discontent}`;
    case "vassal_rebellion": return `${vassalName}: 반란 · 종주국 수도 공격`;
    default: return null;
  }
}

export function GovernancePanel({ player, snapshot, selectedTerritory, runCommand }: GovernancePanelProps) {
  const runtime = useRuntime();
  const runtimeState = useStoreSnapshot(runtime.state);
  const rank = player.isKing || player.rank === "king" ? "king" : player.rank === "grand_lord" ? "grand_lord" : "lord";
  const directVassals = (snapshot.vassalRelations ?? []).filter((relation) => relation.overlordFactionId === player.id);
  const independentCandidates = snapshot.factions.filter((faction) => faction.id !== player.id && faction.aiControlled
    && !(snapshot.vassalRelations ?? []).some((relation) => relation.vassalFactionId === faction.id));
  const politicalHistory = queryChronicle(snapshot.chronicle, {
    categories: ["political", "economic"], factionId: player.id,
  }).slice(-8).reverse();
  const promotion = useMemo(() => {
    if (rank !== "lord") return null;
    try { return checkGrandLordPromotionEligibility(snapshot, player.id); } catch { return null; }
  }, [snapshot, player.id, rank]);
  const recentEvents = runtimeState.vassalEvents
    .map((event) => ({ event, description: describeEvent(event, snapshot.factions) }))
    .filter((item): item is { event: AIFactionEvent; description: string } => item.description !== null)
    .slice(-8).reverse();
  const maxVassals = RANK_GOVERNANCE_RULES.maxDirectVassals[rank];
  const canCommand = rank !== "lord";

  return (
    <section className="governance-panel">
      <h3>작위 및 통치 권한</h3>
      <ul className="hud-stat-list">
        <li><span>현재 작위</span><strong>{RANK_LABELS[rank]}</strong></li>
        <li><span>직속 봉신</span><strong>{directVassals.length} / {maxVassals}</strong></li>
        <li><span>봉신 수락 보너스</span><strong>+{RANK_GOVERNANCE_RULES.acceptanceRankBonus[rank]}</strong></li>
      </ul>
      {rank === "lord" && promotion && (
        <>
          <h4>대영주 승급 조건</h4>
          <p className="hud-muted">거점 3개 · 명성 300 · 서로 다른 가문 유산 2개</p>
          <ul className="hud-requirements">
            {Object.entries(promotion.requirements).map(([key, requirement]) => {
              const labels: Record<string, string> = { settlements: "거점", prestige: "명성", houseLegacies: "가문 유산" };
              return <li key={key}><span>{labels[key] ?? key}</span><strong className={requirement.met ? "is-met" : ""}>{requirement.current} / {requirement.required}</strong></li>;
            })}
          </ul>
          <button type="button" className="hud-primary" disabled={!promotion.eligible}
            onClick={() => runCommand({ type: "PromoteToGrandLord", factionId: player.id }, "대영주로 승급했습니다.")}>
            대영주 승급
          </button>
        </>
      )}
      {rank === "grand_lord" && <p className="hud-success">대영주 권한 활성화 · 직속 봉신 최대 3개 세력</p>}
      {rank === "king" && <p className="hud-success">왕권 활성화 · 직속 봉신 최대 8개 세력</p>}

      <h3>직속 봉신 관리</h3>
      {directVassals.length === 0 ? <p className="hud-muted">휘하 봉신이 없습니다.</p> : directVassals.map((relation) => {
        const faction = snapshot.factions.find((item) => item.id === relation.vassalFactionId);
        const policy = getVassalPolicy(relation);
        const discontent = relation.discontent ?? 0;
        const vassalState = getVassalState(discontent);
        const stateMultiplier = vassalState === "loyal" ? 1 : vassalState === "restless" ? 0.75 : 0;
        const effectiveTributeRate = VASSAL_POLICY_RULES.tributeRate[policy] * stateMultiplier;
        const pendingTarget = snapshot.territories.find((territory) => territory.id === relation.pendingAttackTargetTerritoryId);
        const stateLabels = { loyal: "충성", restless: "동요", disloyal: "이탈 임박", rebellion: "반란" } as const;
        return (
          <article className="governance-vassal" key={relation.vassalFactionId}>
            <div className="governance-vassal-heading">
              <strong>{faction?.name ?? relation.vassalFactionId}</strong>
              <span className={`vassal-state is-${vassalState}`}>{stateLabels[vassalState]}</span>
            </div>
            <div className="governance-meter" role="meter" aria-label="봉신 불만도" aria-valuemin={0} aria-valuemax={100} aria-valuenow={discontent}>
              <span style={{ width: `${discontent}%` }} />
            </div>
            <div className="governance-meta"><span>불만도</span><strong>{discontent} / 100</strong></div>
            <label className="hud-field">공납 정책
              <select value={policy} onChange={(event) => runCommand({
                type: "SetVassalTributePolicy",
                overlordFactionId: player.id,
                vassalFactionId: relation.vassalFactionId,
                policy: event.target.value as TributePolicy,
              }, `${faction?.name ?? "봉신"} 공납 정책을 변경했습니다.`)}>
                {(["generous", "standard", "harsh"] as const).map((item) => (
                  <option key={item} value={item}>{POLICY_LABELS[item]} · 공납 ${Math.round(VASSAL_POLICY_RULES.tributeRate[item] * 100)}% · 파병 ${Math.round(VASSAL_POLICY_RULES.strikeDispatchRate[item] * 100)}%</option>
                ))}
              </select>
            </label>
            <p className="hud-muted">불만도 변화: 시간당 {VASSAL_POLICY_RULES.discontentPerHour[policy] > 0 ? "+" : ""}{VASSAL_POLICY_RULES.discontentPerHour[policy]} · 종주국 병력 부족 시 추가 +{VASSAL_POLICY_RULES.weakOverlordDiscontentPerHour}</p>
            <p className="hud-muted">실효 공납률: {Math.round(effectiveTributeRate * 100)}% · 다음 정산: {formatGameCountdown(relation.nextTributeAt - snapshot.elapsedSeconds)}</p>
            <p className="hud-muted">대기 중 합동 공격: {pendingTarget ? pendingTarget.id : "없음"}</p>
            <p className="hud-muted">공납률은 충성 100%, 동요 75%, 이탈 임박·반란 0%로 적용됩니다.</p>
          </article>
        );
      })}

      <h3>독립 세력 편입</h3>
      {independentCandidates.length === 0
        ? <p className="hud-muted">편입 가능한 독립 AI 세력이 없습니다.</p>
        : independentCandidates.map((faction) => {
          const acceptanceScore = calculateVassalAcceptanceScore(snapshot, player.id, faction.id);
          const eligible = acceptanceScore >= AI_FACTION_RULES.minimumAcceptanceScore;
          return (
            <div className="governance-vassal" key={faction.id}>
              <div className="governance-vassal-heading">
                <strong>{faction.name}</strong>
                <span className={eligible ? "hud-success" : "hud-muted"}>수락 점수 {acceptanceScore} / {AI_FACTION_RULES.minimumAcceptanceScore}</span>
              </div>
              <div className="hud-action-row">
                <span>{eligible ? "수락 조건 충족" : "세력 관계·군사력 조건 미달"}</span>
                <button type="button" disabled={!canCommand || directVassals.length >= maxVassals || !eligible} onClick={() => runCommand({
                  type: "EstablishVassalage", overlordFactionId: player.id, vassalFactionId: faction.id,
                }, `${faction.name} 세력을 봉신으로 편입했습니다.`)}>봉신 편입</button>
              </div>
            </div>
          );
        })}

      <h3>합동 공격 명령</h3>
      <p className="hud-muted">{selectedTerritory ? selectedTerritory.id : "지도에서 적대 영토를 선택하세요."}</p>
      <button type="button" className="hud-primary"
        disabled={!canCommand || !selectedTerritory || directVassals.length === 0}
        onClick={() => selectedTerritory && runCommand({
          type: "RequestJointAttack", overlordFactionId: player.id, targetTerritoryId: selectedTerritory.id,
        }, "직속 봉신에게 합동 공격을 요청했습니다.")}>선택 영토 합동 공격 요청</button>

      <h3>영구 외교 기록</h3>
      {politicalHistory.length === 0 ? <p className="hud-muted">저장된 외교·통치 기록이 없습니다.</p> : (
        <ul className="hud-queue governance-events">
          {politicalHistory.map((event) => (
            <li key={event.id}>
              <span>{describeChronicleEvent(event)}</span>
              <span className="hud-muted">{formatChronicleTime(event.atSeconds)}</span>
            </li>
          ))}
        </ul>
      )}

      <h3>최근 봉신 명령 결과</h3>
      {recentEvents.length === 0 ? <p className="hud-muted">아직 기록된 파병·독립·반란 결과가 없습니다.</p> : (
        <ul className="hud-queue governance-events">
          {recentEvents.map((item, index) => <li key={`${item.event.kind}-${index}`}><span>{item.description}</span></li>)}
        </ul>
      )}
    </section>
  );
}
