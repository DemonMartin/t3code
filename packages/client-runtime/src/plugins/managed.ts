import {
  EnvironmentId,
  type PluginCommandInput,
  type PluginManagedEnvironment,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { connectionRoutes } from "../connection/routes.ts";
import type { ConnectionCatalogEntry, PluginConnectionOwner } from "../connection/catalog.ts";
import { BearerConnectionTarget } from "../connection/model.ts";

export interface ManagedPluginEnvironment extends PluginManagedEnvironment {
  readonly owner: PluginConnectionOwner;
  readonly command: PluginCommandInput;
  /** Set when the plugin offers `resume` and registered its command. */
  readonly resumeCommand?: PluginCommandInput;
}

/**
 * What reaching a managed environment takes first: its plugin's resume command while it is
 * stopped, or waiting while it starts. Only something the user does asks this; listing, syncing
 * and drafts never start an environment.
 */
export function managedEnvironmentWakeStep(
  resource: Pick<ManagedPluginEnvironment, "state" | "resumeCommand"> | undefined,
): "resume" | "wait" | null {
  if (resource?.state === "stopped") return resource.resumeCommand ? "resume" : null;
  return resource?.state === "starting" ? "wait" : null;
}

/** Names the plugin of one environment, as `managedPluginOwnerKey` keys loaded views. */
export function managedPluginOwnerKey(owner: PluginConnectionOwner): string {
  return `${owner.environmentId}:${owner.pluginId}`;
}

function savedManagedOwner(entry: ConnectionCatalogEntry): PluginConnectionOwner | null {
  for (const route of connectionRoutes(entry)) {
    const profile = Option.getOrNull(route.profile);
    if (profile?._tag === "BearerConnectionProfile" && profile.managedBy) return profile.managedBy;
  }
  return null;
}

/**
 * Every environment a plugin manages, as a catalog entry this device has no connection for: its
 * threads are listed from the plugin's report (`shell`) on every device, paired or not. Saved
 * connections take precedence over these; the entries pair only once the environment runs.
 */
export function managedOfflineCatalogEntries(
  resources: readonly ManagedPluginEnvironment[],
): ReadonlyMap<EnvironmentId, ConnectionCatalogEntry> {
  const entries = new Map<EnvironmentId, ConnectionCatalogEntry>();
  for (const resource of resources) {
    const environmentId = EnvironmentId.make(resource.environmentId);
    if (resource.state === "deleted" || environmentId === resource.owner.environmentId) continue;
    entries.set(environmentId, {
      target: new BearerConnectionTarget({
        environmentId,
        label: resource.label,
        connectionId: `managed-offline:${environmentId}`,
      }),
      profile: Option.none(),
      enabled: true,
    });
  }
  return entries;
}

/** Saved catalog entries first; a managed environment without one is listed from its plugin. */
export function withManagedOfflineEntries(
  saved: ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>,
  offline: ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>,
): ReadonlyMap<EnvironmentId, ConnectionCatalogEntry> {
  let merged: Map<EnvironmentId, ConnectionCatalogEntry> | null = null;
  for (const [environmentId, entry] of offline) {
    if (saved.has(environmentId)) continue;
    merged ??= new Map(saved);
    merged.set(environmentId, entry);
  }
  return merged ?? saved;
}

export function createManagedPluginConnections(ports: {
  readonly execute: (environmentId: EnvironmentId, command: PluginCommandInput) => Promise<unknown>;
  readonly connect: (input: {
    readonly pairingUrl: string;
    readonly expectedEnvironmentId: EnvironmentId;
    readonly managedBy: PluginConnectionOwner;
  }) => Promise<void>;
  readonly remove: (input: {
    readonly environmentId: EnvironmentId;
    readonly managedBy: PluginConnectionOwner;
  }) => Promise<void>;
  readonly allowLoopback: (owner: EnvironmentId) => boolean;
  /** Lets the environment connect only while its plugin reports it running. */
  readonly setRunning: (environmentId: EnvironmentId, running: boolean) => void;
  readonly now?: () => number;
}) {
  const pending = new Map<string, Promise<void>>();
  const reportedRunning = new Map<EnvironmentId, boolean>();
  const retries = new Map<string, { count: number; after: number }>();
  let closed = false;
  let latest: readonly ManagedPluginEnvironment[] = [];
  const now = ports.now ?? Date.now;
  const reconcile = (
    resources: readonly ManagedPluginEnvironment[],
    entries: ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>,
    /**
     * Owners (`managedPluginOwnerKey`) whose list loaded. A saved connection one of them no
     * longer lists was deleted, and is removed; an owner that has not answered proves nothing.
     */
    loadedOwners: ReadonlySet<string> = new Set(),
  ) => {
    latest = resources;
    const jobs: Promise<void>[] = [];
    if (!closed)
      for (const resource of resources) {
        const environmentId = EnvironmentId.make(resource.environmentId);
        if (environmentId === resource.owner.environmentId) continue;
        const running = resource.state === "running";
        if (reportedRunning.get(environmentId) === running) continue;
        reportedRunning.set(environmentId, running);
        ports.setRunning(environmentId, running);
      }
    const removeGone = (environmentId: EnvironmentId, owner: PluginConnectionOwner) => {
      const key = `${owner.environmentId}:${owner.pluginId}:${environmentId}`;
      const inFlight = pending.get(key);
      if (inFlight) return jobs.push(inFlight);
      if ((retries.get(key)?.after ?? 0) > now()) return;
      const job = ports
        .remove({ environmentId, managedBy: owner })
        .then(() => {
          retries.delete(key);
        })
        .catch(() => {
          const count = (retries.get(key)?.count ?? 0) + 1;
          retries.set(key, {
            count,
            after: now() + Math.min(3600000, 30000 * 2 ** Math.min(count - 1, 7)),
          });
        })
        .finally(() => pending.delete(key));
      pending.set(key, job);
      jobs.push(job);
    };
    if (!closed)
      for (const [environmentId, entry] of entries) {
        const owner = savedManagedOwner(entry);
        if (
          owner === null ||
          !loadedOwners.has(managedPluginOwnerKey(owner)) ||
          resources.some(
            (resource) =>
              resource.environmentId === environmentId &&
              managedPluginOwnerKey(resource.owner) === managedPluginOwnerKey(owner),
          )
        )
          continue;
        removeGone(environmentId, owner);
      }
    for (const resource of resources) {
      const environmentId = EnvironmentId.make(resource.environmentId);
      if (environmentId === resource.owner.environmentId || closed) continue;
      const key = `${resource.owner.environmentId}:${resource.owner.pluginId}:${environmentId}`;
      const entry = entries.get(environmentId);
      const profile = entry && Option.getOrNull(entry.profile);
      const owned =
        profile?._tag === "BearerConnectionProfile" &&
        profile.managedBy?.environmentId === resource.owner.environmentId &&
        profile.managedBy.pluginId === resource.owner.pluginId;
      const remove = resource.state === "deleted" && owned;
      if (!remove && (resource.state !== "running" || (entry !== undefined && !owned))) continue;
      if (
        !remove &&
        entry &&
        connectionRoutes(entry).some((route) => {
          const candidate = Option.getOrNull(route.profile);
          return (
            candidate?._tag === "BearerConnectionProfile" &&
            candidate.httpBaseUrl.replace(/\/+$/, "") === resource.url.replace(/\/+$/, "")
          );
        })
      )
        continue;
      if (!remove) {
        let url: URL;
        try {
          url = new URL(resource.url);
        } catch {
          continue;
        }
        if (
          !["https:", "http:"].includes(url.protocol) ||
          url.username ||
          url.password ||
          url.search ||
          url.hash
        )
          continue;
        if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
          const controller = entries.get(resource.owner.environmentId);
          const localController =
            controller !== undefined &&
            connectionRoutes(controller).some((route) => {
              const profile = Option.getOrNull(route.profile);
              const address =
                route.target._tag === "PrimaryConnectionTarget"
                  ? route.target.httpBaseUrl
                  : profile?._tag === "BearerConnectionProfile"
                    ? profile.httpBaseUrl
                    : null;
              return (
                address !== null &&
                ["localhost", "127.0.0.1", "[::1]"].includes(new URL(address).hostname)
              );
            });
          if (!localController || !ports.allowLoopback(resource.owner.environmentId)) continue;
        }
      }
      const inFlight = pending.get(key);
      if (inFlight) {
        jobs.push(inFlight);
        continue;
      }
      if ((retries.get(key)?.after ?? 0) > now()) continue;
      const job = (async () => {
        try {
          if (remove) await ports.remove({ environmentId, managedBy: resource.owner });
          else {
            const reply = await ports.execute(resource.owner.environmentId, resource.command);
            if (
              closed ||
              !latest.some(
                (item) => item.environmentId === environmentId && item.state === "running",
              )
            )
              return;
            if (
              typeof reply !== "object" ||
              reply === null ||
              !("$t3" in reply) ||
              reply.$t3 !== "secret" ||
              !("value" in reply) ||
              typeof reply.value !== "string"
            )
              throw new Error("Invalid pairing result");
            if (new URL(reply.value).origin !== new URL(resource.url).origin)
              throw new Error("Pairing origin differs from advertised environment");
            await ports.connect({
              pairingUrl: reply.value,
              expectedEnvironmentId: environmentId,
              managedBy: resource.owner,
            });
          }
          retries.delete(key);
        } catch {
          const count = (retries.get(key)?.count ?? 0) + 1;
          retries.set(key, {
            count,
            after: now() + Math.min(3600000, 30000 * 2 ** Math.min(count - 1, 7)),
          });
        } finally {
          pending.delete(key);
        }
      })();
      pending.set(key, job);
      jobs.push(job);
    }
    return Promise.all(jobs).then(() => undefined);
  };
  return {
    reconcile,
    close: () => {
      closed = true;
    },
  };
}

/**
 * The owning environment of each plugin-managed environment. A saved connection names its owner
 * as soon as the catalog loads; a plugin's live list arrives later and adds those not connected yet.
 */
export function managedEnvironmentOwners(
  entries: ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>,
  resources: ReadonlyArray<Pick<ManagedPluginEnvironment, "environmentId" | "owner">>,
): ReadonlyMap<string, string> {
  const owners = new Map<string, string>();
  for (const [environmentId, entry] of entries) {
    for (const route of connectionRoutes(entry)) {
      const profile = Option.getOrNull(route.profile);
      if (profile?._tag === "BearerConnectionProfile" && profile.managedBy)
        owners.set(environmentId, profile.managedBy.environmentId);
    }
  }
  for (const resource of resources)
    if (resource.environmentId !== resource.owner.environmentId)
      owners.set(resource.environmentId, resource.owner.environmentId);
  return owners;
}
