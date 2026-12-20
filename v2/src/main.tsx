import React, { Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "./styles/ui.css";
const UiPage = lazy(() => import("./dev/UiPage"));
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Suspense fallback={<p>Loading UI kit…</p>}>
      <UiPage />
    </Suspense>
  </React.StrictMode>,
);
