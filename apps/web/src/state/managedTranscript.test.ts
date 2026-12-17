// oxlint-disable t3code/no-mock-soup-in-tests -- fork tests written before the rule; they stub app singletons only.
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";

vi.mock("../rpc/atomRegistry", () => ({ appAtomRegistry: {} }));
vi.mock("./plugins", () => ({ managedPluginEnvironmentsAtom: {}, pluginCatalogsAtom: {} }));
vi.mock("./server", () => ({ serverEnvironment: {} }));

import { showSavedTranscript } from "./managedTranscript";

const transcript = {
  items: [
    {
      position: 0,
      itemId: "item",
      type: "user_message",
      text: "hi",
      updatedAt: "2026-01-01T00:00:10.000Z",
    },
  ],
};

it("shows the saved copy until live, unless this device's own copy is as new", () => {
  expect(showSavedTranscript({ transcript, live: false, localUpdatedAt: null })).toBe(true);
  expect(showSavedTranscript({ transcript, live: true, localUpdatedAt: null })).toBe(false);
  expect(showSavedTranscript({ transcript: null, live: false, localUpdatedAt: null })).toBe(false);
  const at = (iso: string) => DateTime.makeUnsafe(iso);
  expect(
    showSavedTranscript({ transcript, live: false, localUpdatedAt: at("2026-01-01T00:00:05Z") }),
  ).toBe(true);
  expect(
    showSavedTranscript({ transcript, live: false, localUpdatedAt: at("2026-01-01T00:00:20Z") }),
  ).toBe(false);
});
