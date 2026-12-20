import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { createRuntime } from "./app/runtime/runtime";
import { RuntimeProvider } from "./app/runtime/RuntimeContext";
import "./styles.css";

const runtime = createRuntime();
void runtime.boot();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RuntimeProvider runtime={runtime}>
      <App />
    </RuntimeProvider>
  </StrictMode>,
);
