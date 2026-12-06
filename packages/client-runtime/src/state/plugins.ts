import {
  EnvironmentId,
  type PluginCatalog,
  type PluginTone,
  type PluginView,
  type PluginCommandInput,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { type Atom as AtomType, Atom, AsyncResult } from "effect/reactivity";

import { pluginThreadDetailsViews } from "../plugins.ts";
import { managedPluginOwnerKey } from "../plugins/managed.ts";

export interface PluginEnvironmentStatus {
  readonly key: string;
  readonly tone: PluginTone;
  readonly label: string;
  readonly detail: string | null;
}
type StatusByEnvironment = ReadonlyMap<EnvironmentId, readonly PluginEnvironmentStatus[]>;

export function createPluginSummaryAtoms(input: {
  readonly connectedEnvironmentIdsAtom: AtomType.Atom<ReadonlyArray<EnvironmentId>>;
  readonly pluginCatalog: (target: {
    readonly environmentId: EnvironmentId;
    readonly input: Record<string, never>;
  }) => AtomType.Atom<AsyncResult.AsyncResult<PluginCatalog, unknown>>;
  readonly pluginView: (target: {
    readonly environmentId: EnvironmentId;
    readonly input: { readonly pluginId: string; readonly viewId: string };
  }) => AtomType.Atom<AsyncResult.AsyncResult<PluginView, unknown>>;
}) {
  // The last catalog each environment answered. A plugin's change reloads its catalog; until the
  // new one arrives the old one stands, so launchers and their open pickers do not blink away.
  const lastCatalogs = new Map<EnvironmentId, PluginCatalog>();
  /** One row per connected environment; a catalog that has never loaded is null. */
  const pluginCatalogsAtom = Atom.make((get) =>
    get(input.connectedEnvironmentIdsAtom).map((environmentId) => {
      const loaded = AsyncResult.getOrElse(
        get(input.pluginCatalog({ environmentId, input: {} })),
        () => null,
      );
      if (loaded !== null) lastCatalogs.set(environmentId, loaded);
      return { environmentId, catalog: loaded ?? lastCatalogs.get(environmentId) ?? null };
    }),
  );
  /**
   * Toned status items per environment, for thread rows. Read once per environment and kept
   * identical while nothing changed, so memoized rows do not re-render on a plugin refresh.
   */
  const pluginStatusByEnvironmentAtom = Atom.make((get): StatusByEnvironment => {
    const next = new Map<EnvironmentId, readonly PluginEnvironmentStatus[]>();
    for (const { environmentId, catalog } of get(pluginCatalogsAtom)) {
      if (catalog === null) continue;
      for (const { plugin, viewId } of pluginThreadDetailsViews(catalog)) {
        const view = AsyncResult.getOrElse(
          get(input.pluginView({ environmentId, input: { pluginId: plugin.id, viewId } })),
          () => null,
        );
        for (const block of view?.blocks ?? []) {
          if (block.kind !== "status" || block.tone === undefined || block.label === undefined)
            continue;
          const target = block.environmentId
            ? EnvironmentId.make(block.environmentId)
            : environmentId;
          const status = {
            key: `${environmentId}:${plugin.id}:${viewId}:${block.id}`,
            tone: block.tone,
            label: block.label,
            detail: block.detail ?? null,
          };
          next.set(target, [...(next.get(target) ?? []), status]);
        }
      }
    }
    const previous = Option.getOrNull(get.self<StatusByEnvironment>());
    return previous !== null && JSON.stringify([...previous]) === JSON.stringify([...next])
      ? previous
      : next;
  });
  const managedPluginEnvironmentsAtom = Atom.make((get) =>
    get(pluginCatalogsAtom).flatMap(({ environmentId, catalog }) =>
      catalog === null
        ? []
        : catalog.plugins.flatMap((plugin) =>
            plugin.status !== "active"
              ? []
              : plugin.views
                  .filter((view) => view.location === "managed-environments")
                  .flatMap((view) => {
                    const content = AsyncResult.getOrElse(
                      get(
                        input.pluginView({
                          environmentId,
                          input: { pluginId: plugin.id, viewId: view.id },
                        }),
                      ),
                      () => null,
                    );
                    return (content?.blocks ?? []).flatMap((block) => {
                      if (block.kind !== "environment") return [];
                      const command = plugin.commands.find(
                        (command) => command.id === block.connect.command,
                      );
                      if (!command) return [];
                      const resume = plugin.commands.find(
                        (command) => command.id === block.resume?.command,
                      );
                      return [
                        {
                          ...block,
                          owner: { environmentId, pluginId: plugin.id },
                          command: {
                            pluginId: plugin.id,
                            commandId: command.id,
                            permission: command.permission,
                            input: block.connect.input,
                          } satisfies PluginCommandInput,
                          ...(block.resume && resume
                            ? {
                                resumeCommand: {
                                  pluginId: plugin.id,
                                  commandId: resume.id,
                                  permission: resume.permission,
                                  input: block.resume.input,
                                } satisfies PluginCommandInput,
                              }
                            : {}),
                        },
                      ];
                    });
                  }),
          ),
    ),
  );
  /**
   * The owners (`managedPluginOwnerKey`) whose managed-environment lists have loaded, so an
   * environment missing from one is known to be gone rather than not yet reported.
   */
  const managedPluginViewsLoadedAtom = Atom.make((get): ReadonlySet<string> => {
    const next = new Set<string>();
    for (const { environmentId, catalog } of get(pluginCatalogsAtom)) {
      for (const plugin of catalog?.plugins ?? []) {
        if (plugin.status !== "active") continue;
        const views = plugin.views.filter((view) => view.location === "managed-environments");
        if (
          views.length > 0 &&
          views.every((view) =>
            AsyncResult.isSuccess(
              get(
                input.pluginView({
                  environmentId,
                  input: { pluginId: plugin.id, viewId: view.id },
                }),
              ),
            ),
          )
        )
          next.add(managedPluginOwnerKey({ environmentId, pluginId: plugin.id }));
      }
    }
    const previous = Option.getOrNull(get.self<ReadonlySet<string>>());
    return previous !== null &&
      previous.size === next.size &&
      [...next].every((key) => previous.has(key))
      ? previous
      : next;
  });
  return {
    pluginCatalogsAtom,
    pluginStatusByEnvironmentAtom,
    managedPluginEnvironmentsAtom,
    managedPluginViewsLoadedAtom,
  };
}

export {
  createManagedPluginConnections,
  managedEnvironmentOwners,
  managedEnvironmentWakeStep,
  managedOfflineCatalogEntries,
  managedPluginOwnerKey,
  withManagedOfflineEntries,
  type ManagedPluginEnvironment,
} from "../plugins/managed.ts";
