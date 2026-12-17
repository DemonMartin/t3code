import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { EnvironmentId } from "@t3tools/contracts";

import type { AppRouter } from "../../router";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { managedPluginEnvironmentsAtom, pluginCatalogsAtom } from "../../state/plugins";
import { serverEnvironment } from "../../state/server";
import { activeThreadEnvironmentId } from "./managedEnvironmentWakeService";

const TOUCH_INTERVAL_MS = 5 * 60_000;
const CHECK_INTERVAL_MS = 60_000;

/**
 * Someone reading a thread of a running sandbox counts as activity, so its plugin does not stop
 * it under them: while the thread is on screen in a focused tab, the plugin's `touch` command
 * runs at most every five minutes per environment. It never starts a stopped one.
 */
export function startManagedEnvironmentTouch(router: AppRouter): () => void {
  const touchedAt = new Map<string, number>();
  const check = () => {
    if (document.visibilityState !== "visible" || !document.hasFocus()) return;
    const environmentId = activeThreadEnvironmentId(router);
    if (environmentId === null) return;
    const resource = appAtomRegistry
      .get(managedPluginEnvironmentsAtom)
      .find((candidate) => candidate.environmentId === environmentId);
    if (resource?.state !== "running") return;
    if (Date.now() - (touchedAt.get(environmentId) ?? 0) < TOUCH_INTERVAL_MS) return;
    const command = appAtomRegistry
      .get(pluginCatalogsAtom)
      .find((row) => row.environmentId === resource.owner.environmentId)
      ?.catalog?.plugins.find((plugin) => plugin.id === resource.owner.pluginId)
      ?.commands.find((candidate) => candidate.id === "touch");
    if (command === undefined) return;
    touchedAt.set(environmentId, Date.now());
    void runAtomCommand(
      appAtomRegistry,
      serverEnvironment.executePluginCommand,
      {
        environmentId: EnvironmentId.make(resource.owner.environmentId),
        input: {
          pluginId: resource.owner.pluginId,
          commandId: command.id,
          permission: command.permission,
          input: { environmentId },
        },
      },
      { label: "managed-environment:touch", reportFailure: false },
    );
  };
  const interval = setInterval(check, CHECK_INTERVAL_MS);
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", check);
  const unsubscribe = router.subscribe("onResolved", check);
  return () => {
    clearInterval(interval);
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", check);
    unsubscribe();
  };
}
