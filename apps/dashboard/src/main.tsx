import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./shared/styles/base.css";
import { App } from "./app/app.tsx";

const rootElement = document.getElementById("root");
if (rootElement === null) {
  throw new Error("Dashboard root element #root is missing.");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
