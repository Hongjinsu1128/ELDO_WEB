import { useEffect, useRef } from "react";
import { useRuntime } from "../../app/runtime/RuntimeContext";
import { useStoreSnapshot } from "../../ui/hooks/useStoreSnapshot";
import { createPixiApp } from "./createPixiApp";

export function GameCanvas() {
  const runtime = useRuntime();
  const { core } = useStoreSnapshot(runtime.state);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !core) return;
    const handle = createPixiApp(host, core, runtime.ui);
    return () => handle.destroy();
  }, [core, runtime.ui]);

  return <div ref={hostRef} className="map-host" role="region" aria-label="대륙 지도. 지도 캔버스에 포커스한 뒤 방향키로 타일을 선택할 수 있습니다." />;
}
