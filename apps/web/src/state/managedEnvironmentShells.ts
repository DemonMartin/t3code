import {
  managedOfflineCatalogEntries,
  managedPluginOwnerKey,
  type ManagedPluginEnvironment,
} from "@t3tools/client-runtime/state/plugins";
import { environmentShellOverlaysAtom } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, OrchestrationV2ShellSnapshot } from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { Atom } from "effect/reactivity";

import { managedOfflineEntriesAtom } from "../connection/managedOfflineCatalog";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { managedPluginEnvironmentsAtom, managedPluginViewsLoadedAtom } from "./plugins";

const decodeShell = Schema.decodeUnknownOption(Schema.toCodecJson(OrchestrationV2ShellSnapshot));

/**
 * Lists every plugin-managed environment on this device, paired or not, and shows its threads
 * as its plugin last saw them while this client is not connected to it, so a sandbox that
 * finished or stopped while this device was away does not keep the state this device last saw.
 * An owner that is not answering keeps the environments it reported last.
 */
export function startManagedEnvironmentShells(): () => void {
  // Views are read again on every change; a report that did not change keeps its rows.
  const decoded = new Map<
    string,
    { readonly raw: string; readonly shell: OrchestrationV2ShellSnapshot }
  >();
  const reported = new Map<string, readonly ManagedPluginEnvironment[]>();
  const sources = Atom.make((get) => ({
    resources: get(managedPluginEnvironmentsAtom),
    loaded: get(managedPluginViewsLoadedAtom),
  }));
  return appAtomRegistry.subscribe(
    sources,
    ({ resources, loaded }) => {
      const byOwner = new Map<string, ManagedPluginEnvironment[]>();
      for (const resource of resources) {
        const key = managedPluginOwnerKey(resource.owner);
        byOwner.set(key, [...(byOwner.get(key) ?? []), resource]);
      }
      for (const key of reported.keys())
        if (loaded.has(key) || byOwner.has(key)) reported.delete(key);
      for (const [key, owned] of byOwner) reported.set(key, owned);
      const known = [...reported.values()].flat();

      const next = new Map<EnvironmentId, OrchestrationV2ShellSnapshot>();
      for (const resource of known) {
        if (resource.state === "deleted" || resource.shell === undefined) continue;
        const raw = JSON.stringify(resource.shell);
        let entry = decoded.get(resource.environmentId);
        if (entry?.raw !== raw) {
          const shell = Option.getOrNull(decodeShell(resource.shell));
          if (shell === null) continue;
          entry = { raw, shell };
          decoded.set(resource.environmentId, entry);
        }
        next.set(EnvironmentId.make(resource.environmentId), entry.shell);
      }
      const current = appAtomRegistry.get(environmentShellOverlaysAtom);
      if (
        current.size !== next.size ||
        [...next].some(([environmentId, shell]) => current.get(environmentId) !== shell)
      )
        appAtomRegistry.set(environmentShellOverlaysAtom, next);

      const entries = managedOfflineCatalogEntries(known);
      const listed = appAtomRegistry.get(managedOfflineEntriesAtom);
      if (
        listed.size !== entries.size ||
        [...entries].some(
          ([environmentId, entry]) =>
            listed.get(environmentId)?.target.label !== entry.target.label,
        )
      )
        appAtomRegistry.set(managedOfflineEntriesAtom, entries);
    },
    { immediate: true },
  );
}
