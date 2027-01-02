import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { Router } from "./app/router";
import { DataRuntime } from "./data/runtime";
import { registerServiceWorker } from "./sw/register";
import { trackInputModality } from "./lib/input-modality";
import "./styles/tokens.css";
import "./styles/ui.css";
import "./styles/app.css";
import "./styles/daily.css";
import "./styles/overview.css";
import "./styles/entry.css";
async function start() {
  if (import.meta.env.PROD) void registerServiceWorker();
  trackInputModality();
  const root = createRoot(document.getElementById("root")!);
  if (import.meta.env.DEV && window.location.pathname === "/dev/ui") {
    const { default: UiPage } = await import("./dev/UiPage");
    root.render(<UiPage />);
    return;
  }
  let runtime;
  if (import.meta.env.DEV && window.location.pathname === "/dev/shell") {
    const fixture = await import("./dev/shell-runtime");
    runtime = await fixture.createShellRuntime();
  } else {
    runtime = new DataRuntime();
  }
  const router = new Router();
  root.render(<App runtime={runtime} router={router} />);
  if (import.meta.hot)
    import.meta.hot.dispose(() => {
      router.dispose();
      runtime.dispose();
    });
}
void start().catch(() => {
  const root = document.getElementById("root")!;
  root.innerHTML =
    '<main class="route-error"><h1>Shop Pro could not open</h1><p>Check the connection settings, then reload.</p><button type="button" class="button secondary md">Reload</button></main>';
  root.querySelector("button")!.onclick = () => window.location.reload();
});
