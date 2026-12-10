import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

const rootElement = document.getElementById("root");
if (rootElement === null) {
  throw new Error("Dashboard root element #root is missing.");
}

createRoot(rootElement).render(
  <StrictMode>
    <main>Vetoflux</main>
  </StrictMode>,
);
