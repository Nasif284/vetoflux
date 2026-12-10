import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./shared/styles/base.css";
import { parseApiBaseUrl } from "./app/api-base-url.ts";

const rootElement = document.getElementById("root");
if (rootElement === null) {
  throw new Error("Dashboard root element #root is missing.");
}

const apiBaseUrl = parseApiBaseUrl(import.meta.env.VITE_API_BASE_URL);

createRoot(rootElement).render(
  <StrictMode>
    {apiBaseUrl.ok ? <main>Vetoflux</main> : <main role="alert">{apiBaseUrl.message}</main>}
  </StrictMode>,
);
