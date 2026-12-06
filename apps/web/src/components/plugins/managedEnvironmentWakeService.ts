import { EnvironmentRpcUnavailableError } from "@t3tools/client-runtime/rpc";
import { environmentWakeAtom, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { EnvironmentId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { msg } from "gt-react";

import { environmentCatalog } from "../../connection/catalog";
import { m } from "../../i18n/messages";
import type { AppRouter } from "../../router";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import {
  managedEnvironmentConnectedAtom,
  managedEnvironmentDidNotStart,
  readManagedEnvironment,
  wakeManagedEnvironment,
} from "../../state/managedEnvironmentWake";
import { managedWakeReasonForCommand } from "./managedEnvironmentWakePolicy";
import { managedPluginEnvironmentsAtom } from "../../state/plugins";
import { resolveThreadRouteTarget } from "../../threadRoutes";
import { toastManager } from "../ui/toast";

// One toast per environment being started, however many commands wait for it.
const startToasts = new Map<EnvironmentId, { readonly id: string; waiting: number }>();

function showStartToast(environmentId: EnvironmentId, job: Promise<boolean>) {
  let toast = startToasts.get(environmentId);
  if (toast === undefined) {
    toast = {
      // The action may come from the sidebar, where no banner names the environment.
      id: toastManager.add({
        type: "loading",
        title: m(msg`Starting ${{ provider: readManagedEnvironment(environmentId)?.label ?? "" }}`),
        timeout: 0,
      }),
      waiting: 0,
    };
    startToasts.set(environmentId, toast);
  }
  const shown = toast;
  shown.waiting += 1;
  return job.finally(() => {
    shown.waiting -= 1;
    if (shown.waiting > 0 || startToasts.get(environmentId) !== shown) return;
    startToasts.delete(environmentId);
    toastManager.close(shown.id);
  });
}

/** The environment of the server thread on screen, if any. */
export function activeThreadEnvironmentId(router: AppRouter): string | null {
  const target = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  return target?.kind === "server" ? target.threadRef.environmentId : null;
}

/**
 * Run before a command reaches its environment. Only a send, steer, rewind or terminal the user
 * just asked for in the thread on screen starts a sandbox (`managedWakeReasonForCommand`).
 */
const wakeForCommand = (router: AppRouter) => (environmentId: EnvironmentId, label: string) =>
  Effect.suspend(() => {
    const reason = managedWakeReasonForCommand({
      label,
      environmentId,
      activeEnvironmentId: activeThreadEnvironmentId(router),
      userGesture: navigator.userActivation?.isActive !== false,
    });
    if (reason === null) return Effect.succeed(false);
    const job = wakeManagedEnvironment(environmentId, reason);
    if (job === null) return Effect.succeed(false);
    return Effect.promise(() => showStartToast(environmentId, job)).pipe(
      Effect.flatMap((started) =>
        started
          ? Effect.succeed(true)
          : Effect.fail(
              new EnvironmentRpcUnavailableError({
                environmentId,
                message: managedEnvironmentDidNotStart(environmentId),
              }),
            ),
      ),
    );
  });

/**
 * Lets a send or an explicit start wake a stopped sandbox, and reconnects to one that comes
 * back. Opening a thread never starts its sandbox: its saved copy shows until the user sends.
 */
export function startManagedEnvironmentWake(router: AppRouter): void {
  appAtomRegistry.set(environmentWakeAtom, { wake: wakeForCommand(router) });

  const states = new Map<string, string>();
  appAtomRegistry.subscribe(
    managedPluginEnvironmentsAtom,
    (resources) => {
      for (const resource of resources) {
        const previous = states.get(resource.environmentId);
        states.set(resource.environmentId, resource.state);
        const environmentId = EnvironmentId.make(resource.environmentId);
        if (
          previous === undefined ||
          previous === "running" ||
          resource.state !== "running" ||
          appAtomRegistry.get(managedEnvironmentConnectedAtom(environmentId))
        )
          continue;
        // Started elsewhere, such as from the plugin's page: do not wait out the backoff.
        void runAtomCommand(appAtomRegistry, environmentCatalog.retryNow, environmentId, {
          reportFailure: false,
        });
      }
    },
    { immediate: true },
  );
}
