import { expect, it } from "@effect/vitest";
import { EnvironmentId } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { BearerConnectionProfile, type ConnectionCatalogEntry } from "../connection/catalog.ts";
import { BearerConnectionTarget } from "../connection/model.ts";
import {
  createManagedPluginConnections,
  managedEnvironmentOwners,
  managedEnvironmentWakeStep,
  managedOfflineCatalogEntries,
  managedPluginOwnerKey,
  withManagedOfflineEntries,
  type ManagedPluginEnvironment,
} from "./managed.ts";
const controller = EnvironmentId.make("controller");
const guest = EnvironmentId.make("guest");
const owner = { environmentId: controller, pluginId: "sandboxes" };
const source = (input: Partial<ManagedPluginEnvironment> = {}): ManagedPluginEnvironment => ({
  id: "guest",
  kind: "environment",
  environmentId: guest,
  label: "Guest",
  url: "https://guest.test",
  state: "running",
  connect: { id: "pair", label: "Connect", command: "pair", input: {} },
  owner,
  command: {
    pluginId: "sandboxes",
    commandId: "pair",
    permission: "environment:maintain",
    input: {},
  },
  ...input,
});
const saved = (managed = true): ConnectionCatalogEntry => ({
  target: new BearerConnectionTarget({
    environmentId: guest,
    label: "Guest",
    connectionId: "bearer:guest",
  }),
  profile: Option.some(
    new BearerConnectionProfile({
      environmentId: guest,
      label: "Guest",
      connectionId: "bearer:guest",
      httpBaseUrl: "https://guest.test/",
      wsBaseUrl: "wss://guest.test/",
      ...(managed ? { managedBy: owner } : {}),
    }),
  ),
  enabled: true,
});
it("registers once per client, retains stopped connections, and removes only its own deleted connection", async () => {
  const calls: string[] = [];
  const actor = createManagedPluginConnections({
    execute: async () => {
      calls.push("pair");
      return { $t3: "secret", value: "https://guest.test/pair#token=fixture" };
    },
    connect: async (input) => {
      expect(input.expectedEnvironmentId).toBe(guest);
      expect(input.managedBy).toEqual(owner);
      calls.push("connect");
    },
    remove: async () => {
      calls.push("remove");
    },
    allowLoopback: () => false,
    setRunning: () => {},
  });
  await actor.reconcile([source()], new Map());
  expect(calls).toEqual(["pair", "connect"]);
  const entries = new Map([[guest, saved()]]);
  await actor.reconcile([source()], entries);
  await actor.reconcile([source({ state: "stopped" })], entries);
  expect(calls).toEqual(["pair", "connect"]);
  await actor.reconcile([source({ state: "deleted" })], new Map([[guest, saved(false)]]));
  expect(calls).toEqual(["pair", "connect"]);
  await actor.reconcile([source({ state: "deleted" })], entries);
  expect(calls).toEqual(["pair", "connect", "remove"]);
  actor.close();
});
it("coalesces concurrent advertisements and does not pair a sandbox deleted during token issuance", async () => {
  const token = Promise.withResolvers<unknown>();
  let requests = 0,
    connections = 0;
  const actor = createManagedPluginConnections({
    execute: () => {
      requests++;
      return token.promise;
    },
    connect: async () => {
      connections++;
    },
    remove: async () => {},
    allowLoopback: () => false,
    setRunning: () => {},
  });
  const first = actor.reconcile([source()], new Map());
  const second = actor.reconcile([source()], new Map());
  const deleted = actor.reconcile([source({ state: "deleted" })], new Map());
  token.resolve({ $t3: "secret", value: "https://guest.test/pair#token=fixture" });
  await Promise.all([first, second, deleted]);
  expect(requests).toBe(1);
  expect(connections).toBe(0);
  actor.close();
});
it("never consumes a pairing token for a different advertised origin or a manually added machine", async () => {
  let requests = 0,
    connections = 0;
  const actor = createManagedPluginConnections({
    execute: async () => {
      requests++;
      return { $t3: "secret", value: "https://other.test/pair#token=fixture" };
    },
    connect: async () => {
      connections++;
    },
    remove: async () => {},
    allowLoopback: () => false,
    setRunning: () => {},
    now: () => 0,
  });
  await actor.reconcile([source()], new Map([[guest, saved(false)]]));
  expect(requests).toBe(0);
  await actor.reconcile([source()], new Map());
  expect(requests).toBe(1);
  expect(connections).toBe(0);
  await actor.reconcile([source()], new Map());
  expect(requests).toBe(1);
  actor.close();
});
it("does not treat a remote controller Docker loopback address as local", async () => {
  let requests = 0;
  const actor = createManagedPluginConnections({
    execute: async () => {
      requests++;
      return null;
    },
    connect: async () => {},
    remove: async () => {},
    allowLoopback: () => true,
    setRunning: () => {},
  });
  await actor.reconcile([source({ url: "http://127.0.0.1:1234" })], new Map());
  expect(requests).toBe(0);
  actor.close();
});
it("knows who owns a managed environment from its saved connection, before any plugin answers", () => {
  // At startup the catalog is ready while the plugin's own list is still loading.
  const entries = new Map([
    [guest, saved()],
    [controller, { ...saved(false), enabled: true }],
  ]);
  expect([...managedEnvironmentOwners(entries, [])]).toEqual([[guest, controller]]);
  expect([...managedEnvironmentOwners(new Map([[guest, saved(false)]]), [])]).toEqual([]);
  // A sandbox the plugin lists is known before this client has connected to it.
  const pending = EnvironmentId.make("pending");
  expect([
    ...managedEnvironmentOwners(entries, [source({ environmentId: pending }), source()]),
  ]).toEqual([
    [guest, controller],
    [pending, controller],
  ]);
});
it("starts a managed environment only while it is stopped and its plugin can resume it", () => {
  const resumeCommand = source().command;
  expect(managedEnvironmentWakeStep(source({ state: "stopped", resumeCommand }))).toBe("resume");
  // Without a resume command the plugin gave no way back: the connection fails as before.
  expect(managedEnvironmentWakeStep(source({ state: "stopped" }))).toBeNull();
  // Someone already started it; a command only has to wait.
  expect(managedEnvironmentWakeStep(source({ state: "starting", resumeCommand }))).toBe("wait");
  for (const state of ["running", "stopping", "deleting", "deleted", "error"] as const) {
    expect(managedEnvironmentWakeStep(source({ state, resumeCommand }))).toBeNull();
  }
  // Not a managed environment, or its plugin has not answered yet.
  expect(managedEnvironmentWakeStep(undefined)).toBeNull();
});

it("lists every managed environment the device has not paired, and the saved connection wins", () => {
  const offline = managedOfflineCatalogEntries([
    source({ state: "stopped" }),
    source({ environmentId: "gone", state: "deleted" }),
    source({ environmentId: controller }),
  ]);
  expect([...offline.keys()]).toEqual([guest]);
  expect(offline.get(guest)?.target.label).toBe("Guest");
  expect(Option.isNone(offline.get(guest)!.profile)).toBe(true);
  const empty = new Map<EnvironmentId, ConnectionCatalogEntry>();
  expect(withManagedOfflineEntries(empty, offline).get(guest)).toBe(offline.get(guest));
  const paired = new Map([[guest, saved()]]);
  expect(withManagedOfflineEntries(paired, offline)).toBe(paired);
});
it("removes its saved connection once the owner's loaded list no longer has it", async () => {
  const removed: string[] = [];
  const actor = createManagedPluginConnections({
    execute: async () => ({}),
    connect: async () => {},
    remove: async (input) => {
      removed.push(input.environmentId);
    },
    allowLoopback: () => false,
    setRunning: () => {},
  });
  const entries = new Map([[guest, saved()]]);
  // Not loaded yet: absence proves nothing.
  await actor.reconcile([], entries);
  expect(removed).toEqual([]);
  await actor.reconcile(
    [source({ state: "stopped" })],
    entries,
    new Set([managedPluginOwnerKey(owner)]),
  );
  expect(removed).toEqual([]);
  await actor.reconcile(
    [],
    new Map([[guest, saved(false)]]),
    new Set([managedPluginOwnerKey(owner)]),
  );
  expect(removed).toEqual([]);
  await actor.reconcile([], entries, new Set([managedPluginOwnerKey(owner)]));
  expect(removed).toEqual([guest]);
  actor.close();
});

it("lets a managed environment connect only while its plugin reports it running, before pairing", async () => {
  const calls: string[] = [];
  const actor = createManagedPluginConnections({
    execute: async () => {
      calls.push("pair");
      return { $t3: "secret", value: "https://guest.test/pair#token=fixture" };
    },
    connect: async () => {
      calls.push("connect");
    },
    remove: async () => {},
    allowLoopback: () => false,
    setRunning: (environmentId, running) => {
      calls.push(`${environmentId}:${running}`);
    },
  });
  const entries = new Map([[guest, saved()]]);
  await actor.reconcile([source({ state: "stopped" })], entries);
  await actor.reconcile([source({ state: "stopped" })], entries);
  expect(calls).toEqual(["guest:false"]);
  await actor.reconcile([source({ state: "running" })], new Map());
  expect(calls).toEqual(["guest:false", "guest:true", "pair", "connect"]);
  actor.close();
});
