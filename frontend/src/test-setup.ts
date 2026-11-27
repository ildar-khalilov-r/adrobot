import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// NOTE: jsdom implements neither of these, and cmdk calls both while mounting and moving selection.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView ??= () => {};

afterEach(cleanup);
