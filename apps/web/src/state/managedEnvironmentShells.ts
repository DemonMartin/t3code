import { environmentShellOverlaysAtom } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, OrchestrationV2ShellSnapshot } from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { managedPluginEnvironmentsAtom } from "./plugins";

const decodeShell = Schema.decodeUnknownOption(Schema.toCodecJson(OrchestrationV2ShellSnapshot));

/**
 * Shows each plugin-managed environment's threads as its plugin last saw them while this client
 * is not connected to it, so a sandbox that finished or stopped while this device was away does
 * not keep the state this device last saw.
 */
export function startManagedEnvironmentShells(): () => void {
  // Views are read again on every change; a report that did not change keeps its rows.
  const decoded = new Map<
    string,
    { readonly raw: string; readonly shell: OrchestrationV2ShellSnapshot }
  >();
  return appAtomRegistry.subscribe(
    managedPluginEnvironmentsAtom,
    (resources) => {
      const next = new Map<EnvironmentId, OrchestrationV2ShellSnapshot>();
      for (const resource of resources) {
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
        current.size === next.size &&
        [...next].every(([environmentId, shell]) => current.get(environmentId) === shell)
      )
        return;
      appAtomRegistry.set(environmentShellOverlaysAtom, next);
    },
    { immediate: true },
  );
}
