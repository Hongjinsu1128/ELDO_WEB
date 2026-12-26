import { useState } from "react";
import { MAP_SIZE_PRESETS, type MapSize, type Difficulty } from "../core/newGame";
import { useRuntime } from "./runtime/RuntimeContext";
import { useStoreSnapshot } from "../ui/hooks/useStoreSnapshot";
import { Hud } from "../ui/hud/Hud";
import { isPlayerDefeated } from "../core";

function BootScreen({ title, detail, action }: { title: string; detail: string; action?: { label: string; run: () => void } }) {
  return (
    <main className="boot-screen">
      <section className="boot-card">
        <h1>ELDORIA</h1>
        <h2>{title}</h2>
        <p>{detail}</p>
        {action && <button type="button" onClick={action.run}>{action.label}</button>}
      </section>
    </main>
  );
}

function NewGameScreen({ onStart, onContinue }: { onStart: (options: { mapSize: MapSize; factionCount: number; difficulty: Difficulty }) => void; onContinue?: () => void }) {
  const [mapSize, setMapSize] = useState<MapSize>("small");
  const [factionCount, setFactionCount] = useState<number>(MAP_SIZE_PRESETS.small.defaultFactions);
  const preset = MAP_SIZE_PRESETS[mapSize];
  const [difficulty, setDifficulty] = useState<Difficulty>("intermediate");
  return (
    <main className="landing-screen">
      <section className="landing-copy">
        <h1>ELDORIA</h1>
        <label>지도 크기 <select value={mapSize} onChange={(event) => { const size = event.target.value as MapSize; setMapSize(size); setFactionCount(MAP_SIZE_PRESETS[size].defaultFactions); }}><option value="small">소형 (64×64)</option><option value="medium">중형 (96×96)</option><option value="large">대형 (128×128)</option></select></label>
        <label>난이도 <select value={difficulty} onChange={e => setDifficulty(e.target.value as Difficulty)}><option value="beginner">초급</option><option value="intermediate">중급</option><option value="advanced">고급</option></select></label>
        <label>세력 수 <input type="number" min={preset.minFactions} max={preset.maxFactions} value={factionCount} onChange={(event) => setFactionCount(Math.max(preset.minFactions, Math.min(preset.maxFactions, Number(event.target.value) || preset.minFactions)))} /></label>
        <div className="landing-actions">
          <button type="button" className="landing-start" onClick={onContinue ?? (() => onStart({ mapSize, factionCount, difficulty }))}>{onContinue ? "이어하기" : "게임 시작"}</button>
          {onContinue && <button type="button" className="landing-new-game" onClick={() => onStart({ mapSize, factionCount, difficulty })}>새 게임</button>}
        </div>
      </section>
    </main>
  );
}

export function App() {
  const runtime = useRuntime();
  const [entered, setEntered] = useState(false);
  const state = useStoreSnapshot(runtime.state);

  if (state.screen === "loading") {
    return <BootScreen title="저장 데이터 확인 중" detail="브라우저 저장소를 확인하고 있습니다." />;
  }
  if (state.screen === "new-game") {
    return <NewGameScreen onStart={(options) => { runtime.startNewGame(options); setEntered(true); }} />;
  }
  if (state.screen === "ready" && !entered) {
    return <NewGameScreen
      onContinue={() => setEntered(true)}
      onStart={(options) => {
        if (!window.confirm("현재 왕국을 새 왕국으로 교체할까요? 저장하지 않은 진행 상황은 사라집니다.")) return;
        runtime.startNewGame(options);
        setEntered(true);
      }}
    />;
  }
  const campaign = state.core?.getSnapshot();
  if (campaign && isPlayerDefeated(campaign)) {
    const elapsedHours = Math.floor(campaign.elapsedSeconds / 3600);
    const elapsedMinutes = Math.floor((campaign.elapsedSeconds % 3600) / 60);
    return (
      <main className="boot-screen">
        <section className="boot-card" aria-labelledby="campaign-defeat-title">
          <h1>ELDORIA</h1>
          <h2 id="campaign-defeat-title">왕국의 몰락</h2>
          <p>모든 정착지를 잃었고 출정 중인 부대도 남아 있지 않습니다.</p>
          <p>이번 왕국은 패배로 종료되었습니다.</p>
          <p>총 플레이 시간: {elapsedHours}시간 {elapsedMinutes}분</p>
          <button type="button" onClick={() => void runtime.save()}>
            {state.saveStatus === "saved" ? "패배 기록 저장 완료" : state.saveStatus === "saving" ? "저장 중..." : "패배 기록 저장"}
          </button>
          <button type="button" onClick={() => {
            if (!window.confirm("새 왕국을 시작할까요? 현재 패배 기록은 먼저 저장하는 것을 권장합니다.")) return;
            runtime.startNewGame();
            setEntered(true);
          }}>새 왕국 시작</button>
        </section>
      </main>
    );
  }
  if (campaign?.victory) {
    const winnerName = campaign.factions.find((faction) => faction.id === campaign.victory?.winnerFactionId)?.name
      ?? "승리 세력";
    const elapsedHours = Math.floor(campaign.victory.achievedAtSeconds / 3600);
    const elapsedMinutes = Math.floor((campaign.victory.achievedAtSeconds % 3600) / 60);
    return (
      <main className="boot-screen">
        <section className="boot-card" aria-labelledby="campaign-victory-title">
          <h1>ELDORIA</h1>
          <h2 id="campaign-victory-title">대륙 패권 달성</h2>
          <p><strong>{winnerName}</strong>이(가) 네 기후권을 장악하고 모든 적대 세력을 제압했습니다.</p>
          <p>총 플레이 시간: {elapsedHours}시간 {elapsedMinutes}분</p>
          <p>이 캠페인은 승리로 종료되었습니다. 승리 기록을 저장하거나 새로운 왕국을 시작할 수 있습니다.</p>
          <button type="button" onClick={() => void runtime.save()}>
            {state.saveStatus === "saved" ? "승리 기록 저장 완료" : state.saveStatus === "saving" ? "저장 중..." : "승리 기록 저장"}
          </button>
          <button type="button" onClick={() => {
            if (!window.confirm("새 왕국을 시작할까요? 현재 승리 기록은 먼저 저장하는 것을 권장합니다.")) return;
            runtime.startNewGame();
            setEntered(true);
          }}>새 왕국 시작</button>
        </section>
      </main>
    );
  }

  if (state.screen === "error") {
    const detail = state.loadResult?.kind === "corrupt"
      ? "저장 데이터가 손상되어 자동으로 덮어쓰지 않았습니다."
      : state.loadResult?.kind === "unsupported_version"
        ? "이 저장 데이터는 현재 버전에서 지원하지 않습니다. 데이터를 보존했습니다."
        : "브라우저 저장소에 접근할 수 없습니다. 저장 데이터는 변경하지 않았습니다.";
    return <BootScreen title="게임 데이터를 불러오지 못했습니다" detail={detail} action={{ label: "다시 확인", run: () => void runtime.boot() }} />;
  }
  return <Hud />;
}
