import { useRef, useState } from "react";
import { RESOURCE_DEFINITIONS } from "../../core";
import { useRuntime } from "../../app/runtime/RuntimeContext";
import { useStoreSnapshot } from "../hooks/useStoreSnapshot";
import { useGameSnapshot, useUiState } from "../hooks/useGame";

const ASSET_ATLAS = `${import.meta.env.BASE_URL}assets/eldoria/ui/atlases/building-resource-atlas.webp`;

function formatGameTime(totalSeconds: number): string {
  const s = Math.floor(totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}시간 ${String(m).padStart(2, "0")}분 ${String(s % 60).padStart(2, "0")}초`;
}

const RESOURCE_ORDER = [
  { key: "wood", asset: "lumber_mill", short: "목재" },
  { key: "stone", asset: "quarry", short: "석재" },
  { key: "iron", asset: "iron_mine", short: "철" },
  { key: "food", asset: "farm", short: "식량" },
  { key: "gold", asset: "trading_post", short: "금화" },
] as const;

export function TopBar() {
  const runtime = useRuntime();
  const runtimeState = useStoreSnapshot(runtime.state);
  const snapshot = useGameSnapshot();
  const { selectedId } = useUiState();
  const importInput = useRef<HTMLInputElement>(null);
  const [fileStatus, setFileStatus] = useState("");
  const player = snapshot.factions.find((faction) => !faction.aiControlled);
  const capital = snapshot.territories.find((territory) =>
    territory.ownerFactionId === player?.id && territory.kind === "capital");
  const selectedCoordinates = selectedId?.startsWith("tile:")
    ? selectedId.slice(5).split(",").map(Number) : null;
  const selectedTerritory = selectedCoordinates?.length === 2
    ? snapshot.territories.find((territory) =>
      territory.position.x === selectedCoordinates[0] && territory.position.y === selectedCoordinates[1])
    : undefined;
  const activeSettlement = selectedTerritory?.ownerFactionId === player?.id ? selectedTerritory : capital;
  const activeResources = activeSettlement?.economyState?.resources;
  const saveLabel = runtimeState.saveStatus === "saving" ? "저장 중…"
    : runtimeState.saveStatus === "saved" ? "저장 완료"
      : runtimeState.saveStatus === "failed" ? "저장 실패" : "";

  const exportSave = () => {
    const contents = runtime.exportSave();
    if (!contents) { setFileStatus("내보내기 실패"); return; }
    const blob = new Blob([contents], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "eldoria-save-" + new Date().toISOString().slice(0, 10) + ".json";
    anchor.click();
    URL.revokeObjectURL(url);
    setFileStatus("저장 파일을 내보냈습니다.");
  };

  return (
    <header className="hud-top">
      <div className="hud-brand">
        <span className="hud-brand-crest"><img src={`${import.meta.env.BASE_URL}assets/eldoria/ui/branding/faction-crest.png`} alt="" /></span>
        <span className="hud-brand-copy"><strong>ELDORIA</strong><small>{player?.name ?? "세력 없음"}</small></span>
      </div>
      <div className="hud-resource-bar" role="group" aria-label={`${activeSettlement?.id ?? "수도"} 보유 자원`}>
        {RESOURCE_ORDER.map(({ key, asset, short }) => (
          <div className="hud-resource" key={key} title={RESOURCE_DEFINITIONS[key].description}>
            <span><i className={`hud-resource-icon village-asset-sprite asset-${asset}`} style={{ backgroundImage: `url(${ASSET_ATLAS})` }} aria-hidden="true" />{short}</span>
            <strong>{Math.floor(activeResources?.[key] ?? 0).toLocaleString("ko-KR")}</strong>
          </div>
        ))}
      </div>
      <div className="hud-top-actions">
        <div className="hud-clock">
          <span className="hud-clock-label">왕국 시각</span>
          <time className="hud-game-time" aria-label="게임 경과 시간">{formatGameTime(snapshot.elapsedSeconds)}</time>
        </div>
        <div className="hud-time-controls" role="group" aria-label="게임 시간 제어">
          <button type="button" className="pause-button" onClick={() => runtime.setPaused(!runtimeState.paused)} aria-pressed={runtimeState.paused} aria-label={runtimeState.paused ? "재개" : "일시정지"}>
            {runtimeState.paused ? "▶ 재개" : "Ⅱ 정지"}
          </button>
          {[1, 5, 20].map((speed) => (
            <button key={speed} type="button" className={runtimeState.speed === speed ? "is-selected" : undefined}
              onClick={() => runtime.setSpeed(speed as 1 | 5 | 20)} aria-pressed={runtimeState.speed === speed}>{speed}x</button>
          ))}
        </div>
        <details className="hud-utility-menu">
          <summary aria-label="저장 및 게임 메뉴">⚙ 메뉴</summary>
          <div className="hud-utility-popover">
            {saveLabel && <span className="hud-save-status" role="status" aria-live="polite">{saveLabel}</span>}
            <button type="button" onClick={() => void runtime.save()} disabled={runtimeState.saveStatus === "saving"} aria-label="저장">게임 저장</button>
            <button type="button" onClick={exportSave} aria-label="내보내기">저장 파일 내보내기</button>
            <button type="button" onClick={() => importInput.current?.click()} disabled={runtimeState.saveStatus === "saving"} aria-label="가져오기">저장 파일 가져오기</button>
            {fileStatus && <span className="hud-save-status" role="status" aria-live="polite">{fileStatus}</span>}
          </div>
        </details>
        <input ref={importInput} type="file" accept=".json,application/json" hidden aria-label="저장 파일 선택"
          onChange={async (event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!file) return;
            try {
              const contents = await file.text();
              if (!window.confirm("현재 게임을 선택한 저장 파일로 교체할까요?")) return;
              const imported = await runtime.importSave(contents);
              setFileStatus(imported ? "저장 파일을 불러왔습니다. 게임은 일시정지 상태입니다." : "파일이 손상되었거나 저장에 실패했습니다. 현재 게임은 유지됩니다.");
            } catch { setFileStatus("파일을 읽지 못했습니다. 현재 게임은 유지됩니다."); }
          }} />
      </div>
      {runtimeState.battleNotifications.length > 0 && (
        <section className="hud-battle-alert" role="alert" aria-live="assertive">
          <strong>전투 발생 — 20x 진행이 자동 일시정지되었습니다.</strong>
          <ul>{runtimeState.battleNotifications.map((event) => (
            <li key={event.marchId}>{event.territoryId}: {event.winner === "attacker" ? "공격군 승리" : "방어군 승리"}{event.captured ? " · 영토 점령" : ""} · 손실 공격군 {event.attackerLosses} / 방어군 {event.defenderLosses}</li>
          ))}</ul>
          <button type="button" onClick={runtime.clearBattleNotifications}>알림 닫기</button>
        </section>
      )}
    </header>
  );
}
