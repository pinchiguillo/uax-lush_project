import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import App from "./App";
import { getAccessToken } from "./consumers/session";

// Sin sesión no se monta nada: getAccessToken redirige a auth y no se resuelve.
await getAccessToken();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter><App /></BrowserRouter>
  </StrictMode>,
);
