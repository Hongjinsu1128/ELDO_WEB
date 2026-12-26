import { useState } from "react";
import { GameCanvas } from "../../rendering/pixi/GameCanvas";
import { SidePanel, type PanelTab } from "./SidePanel";
import { TopBar } from "./TopBar";
import { VillageView } from "./VillageView";
import { WorldTroops } from "./WorldTroops";
import type { BuildingType } from "../../core";

const NAV_ITEMS: { id: PanelTab; icon: string; label: string; detail: string }[] = [
  { id: "economy", icon: "⌂", label: "마을 관리", detail: "건설과 생산" },
  { id: "world", icon: "🌐", label: "세계 지도", detail: "영토와 군사" },
  { id: "realm", icon: "♜", label: "통치", detail: "작위와 봉신" },
  { id: "legacy", icon: "✦", label: "가문 유산", detail: "계승과 유물" },
  { id: "chronicle", icon: "▤", label: "연대기", detail: "전투와 세계사" },
];

function RealmNavigation({ activeTab, onSelect }: { activeTab: PanelTab; onSelect: (tab: PanelTab) => void }) {
  return (
    <aside className="realm-navigation">
      <div className="realm-navigation-title">왕국 메뉴</div>
      <nav aria-label="왕국 메뉴">
        {NAV_ITEMS.map((item) => (
          <button key={item.id} type="button" className={activeTab === item.id ? "is-active" : ""}
            aria-pressed={activeTab === item.id} onClick={() => onSelect(item.id)}>
            <span className="realm-nav-icon" aria-hidden="true">{item.icon}</span>
            <span className="realm-nav-copy"><strong>{item.label}</strong><small>{item.detail}</small></span>
            <span className="realm-nav-arrow" aria-hidden="true">›</span>
          </button>
        ))}
      </nav>
      <div className="realm-navigation-note">
        <span className="realm-nav-seal">E</span>
        <strong>ELDORIA</strong>
        <small>왕국의 시대</small>
      </div>
    </aside>
  );
}

export function Hud() {
  const [activeTab, setActiveTab] = useState<PanelTab>("economy");
  const [selectedBuilding, setSelectedBuilding] = useState<BuildingType>("farm");
  const [settlementId, setSettlementId] = useState("");
  return (
    <div className="hud-root">
      <TopBar settlementId={settlementId} />
      <RealmNavigation activeTab={activeTab} onSelect={setActiveTab} />
      <main className="hud-map" aria-label={activeTab === "economy" ? "마을 관리" : "엘도리아 월드맵"}>
        {activeTab === "economy" ? <VillageView selectedBuilding={selectedBuilding} onSelectBuilding={setSelectedBuilding} settlementId={settlementId} /> : (
          <div className="map-frame">
            <div className="map-frame-heading">
              <span>THE REALM OF ELDORIA</span>
              <strong>왕국 지도</strong>
              <span className="map-frame-hint">드래그 이동 · 휠 확대 · 타일 선택</span>
            </div>
            <GameCanvas />
            <WorldTroops settlementId={settlementId} />
          </div>
        )}
      </main>
      <SidePanel activeTab={activeTab} selectedBuilding={selectedBuilding} settlementId={settlementId} onSettlementChange={setSettlementId} />
      <footer className="hud-bottom">
        <span>ELDORIA <i>·</i> 왕국 경영 시뮬레이션</span>
        <span>영토 확장 <i>·</i> 경제 성장 <i>·</i> 외교와 전쟁</span>
      </footer>
    </div>
  );
}
