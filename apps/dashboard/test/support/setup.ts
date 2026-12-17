import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// CI runs tests next to typecheck and lint, so give async DOM queries extra headroom.
configure({ asyncUtilTimeout: 3000 });

afterEach(() => {
  cleanup();
});
