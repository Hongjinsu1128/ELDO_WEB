import { useEffect, useMemo, useState } from "react";
import {
  CHRONICLE_CATEGORIES, CHRONICLE_EVENT_CATEGORY, describeChronicleEvent, formatChronicleTime,
  queryChronicle, type ChronicleCategory, type GameState,
} from "../../core";

const CATEGORY_LABELS: Record<ChronicleCategory, string> = {
  military: "군사", territorial: "영토", political: "정치", economic: "경제", world: "세계사",
};
export const CHRONICLE_PAGE_SIZE = 25;

interface ChroniclePanelProps {
  snapshot: GameState;
}

/** World Chronicle viewer: filters + newest-first pagination so only one page is ever rendered. */
export function ChroniclePanel({ snapshot }: ChroniclePanelProps) {
  const [category, setCategory] = useState<ChronicleCategory | "all">("all");
  const [factionId, setFactionId] = useState("all");
  const [page, setPage] = useState(0);

  const matches = useMemo(() => queryChronicle(snapshot.chronicle, {
    categories: category === "all" ? undefined : [category],
    factionId: factionId === "all" ? undefined : factionId,
  }), [snapshot.chronicle, category, factionId]);
  const pageCount = Math.max(1, Math.ceil(matches.length / CHRONICLE_PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  useEffect(() => { if (page !== safePage) setPage(safePage); }, [page, safePage]);

  // Page 0 = newest events; each page is shown in reverse chronological order.
  const end = matches.length - safePage * CHRONICLE_PAGE_SIZE;
  const visible = matches.slice(Math.max(0, end - CHRONICLE_PAGE_SIZE), end).reverse();

  return (
    <div className="chronicle-panel" data-testid="world-chronicle">
      <h3>세계 연대기</h3>
      <label className="hud-field">분류
        <select value={category} onChange={(event) => { setCategory(event.target.value as ChronicleCategory | "all"); setPage(0); }}>
          <option value="all">전체</option>
          {CHRONICLE_CATEGORIES.map((id) => <option key={id} value={id}>{CATEGORY_LABELS[id]}</option>)}
        </select>
      </label>
      <label className="hud-field">세력
        <select value={factionId} onChange={(event) => { setFactionId(event.target.value); setPage(0); }}>
          <option value="all">전체</option>
          {snapshot.factions.map((faction) => <option key={faction.id} value={faction.id}>{faction.name}</option>)}
        </select>
      </label>
      <p className="hud-muted" role="status">
        {snapshot.chronicle.length === 0 ? "기록된 역사가 없습니다."
          : `${matches.length.toLocaleString()}건 / 전체 ${snapshot.chronicle.length.toLocaleString()}건`}
      </p>
      {snapshot.chronicle.length > 0 && matches.length === 0 && <p className="hud-muted">조건에 맞는 기록이 없습니다.</p>}
      <ol className="chronicle-list">
        {visible.map((event) => {
          const eventCategory = CHRONICLE_EVENT_CATEGORY[event.type];
          return (
            <li key={event.id} className={`chronicle-event is-${eventCategory}`} data-event-type={event.type}>
              <div className="chronicle-event-head">
                <span className={`chronicle-tag is-${eventCategory}`}>{CATEGORY_LABELS[eventCategory]}</span>
                <time>{formatChronicleTime(event.atSeconds)}</time>
              </div>
              <p>{describeChronicleEvent(event)}</p>
            </li>
          );
        })}
      </ol>
      {matches.length > CHRONICLE_PAGE_SIZE && (
        <div className="chronicle-pager">
          <button type="button" disabled={safePage >= pageCount - 1} onClick={() => setPage(pageCount - 1)}>« 처음</button>
          <button type="button" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>‹ 이전</button>
          <span>{safePage + 1} / {pageCount}</span>
          <button type="button" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>다음 ›</button>
          <button type="button" disabled={safePage === 0} onClick={() => setPage(0)}>최신 »</button>
        </div>
      )}
    </div>
  );
}
