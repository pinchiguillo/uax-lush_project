import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import App from "./App";
import { applyTheme } from "./components/helpers";
import { backofficeConsumer } from "./consumers/backoffice";
import { getAccessToken } from "./consumers/session";

// Sin sesión no se monta nada: getAccessToken redirige a auth y no se resuelve.
await getAccessToken();

applyTheme(backofficeConsumer.getSnapshot().preferences.theme);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
