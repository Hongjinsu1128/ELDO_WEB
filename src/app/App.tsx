import { useState } from "react";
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

function NewGameScreen({ onStart, onContinue }: { onStart: () => void; onContinue?: () => void }) {
  return (
    <main className="landing-screen">
      <header className="landing-brand">
        <img src={`${import.meta.env.BASE_URL}assets/eldoria/ui/branding/faction-crest.png`} alt="" />
        <span><strong>ELDORIA</strong><small>THE AGE OF KINGDOMS</small></span>
      </header>
      <section className="landing-copy">
        <h2 className="landing-accessible-heading">새로운 여정</h2>
        <span className="landing-kicker">A KINGDOM STRATEGY SAGA</span>
        <h1>제국은 무너졌다.<br /><em>왕국의 시대가 시작된다.</em></h1>
        <p className="landing-story">고대 제국의 폐허 위에 흩어진 18개 귀족 가문의 유산.<br />황실의 비밀을 찾아 대륙을 통일하고, 당신의 왕국을 세우십시오.</p>
        <div className="landing-actions">
          {onContinue ? (
            <>
              <button type="button" className="landing-start" aria-label="왕국 이어하기" onClick={onContinue}><span>왕국 이어하기</span><strong>→</strong></button>
              <button type="button" className="landing-new-game" onClick={onStart}>새로운 왕국 개척</button>
            </>
          ) : <button type="button" className="landing-start" aria-label="새 게임 시작" onClick={onStart}><span>새로운 왕국 세우기</span><strong>→</strong></button>}
          <span className="landing-note">60 × 60 대륙 · 7개 경쟁 세력 · 끝없는 패권 전쟁</span>
        </div>
      </section>
      <section className="landing-pillars" aria-label="게임 주요 특징">
        <article><span>Ⅰ</span><div><strong>왕국을 일구다</strong><small>생산지를 확장하고 수도를 성장시키세요.</small></div></article>
        <article><span>Ⅱ</span><div><strong>대륙을 정복하다</strong><small>중립 마을과 고대 유적을 차지하세요.</small></div></article>
        <article><span>Ⅲ</span><div><strong>왕좌를 차지하다</strong><small>가문과 봉신을 이끌어 패권을 쟁취하세요.</small></div></article>
      </section>
      <footer className="landing-footer"><span>ELDORIA</span><span>STRATEGY · LEGACY · CONQUEST</span><span>당신의 역사가 이곳에서 시작됩니다.</span></footer>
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
    return <NewGameScreen onStart={() => { runtime.startNewGame(); setEntered(true); }} />;
  }
  if (state.screen === "ready" && !entered) {
    return <NewGameScreen
      onContinue={() => setEntered(true)}
      onStart={() => {
        if (!window.confirm("현재 왕국을 새 왕국으로 교체할까요? 저장하지 않은 진행 상황은 사라집니다.")) return;
        runtime.startNewGame();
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
