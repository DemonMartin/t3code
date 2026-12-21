// oxlint-disable t3code/no-mock-soup-in-tests -- fork tests written before the rule; they stub app singletons only.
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

it("shows the saved copy until live, unless this device already holds every item finished", () => {
  expect(showSavedTranscript({ transcript, live: false, localItems: null })).toBe(true);
  expect(showSavedTranscript({ transcript, live: true, localItems: null })).toBe(false);
  expect(showSavedTranscript({ transcript: null, live: false, localItems: null })).toBe(false);
  expect(showSavedTranscript({ transcript, live: false, localItems: [] })).toBe(true);
  expect(
    showSavedTranscript({
      transcript,
      live: false,
      localItems: [{ id: "other", status: "completed" }],
    }),
  ).toBe(true);
  expect(
    showSavedTranscript({
      transcript,
      live: false,
      localItems: [{ id: "item", status: "completed" }],
    }),
  ).toBe(false);
  expect(
    showSavedTranscript({
      transcript,
      live: false,
      localItems: [{ id: "item", status: "running" }],
    }),
  ).toBe(true);
});
