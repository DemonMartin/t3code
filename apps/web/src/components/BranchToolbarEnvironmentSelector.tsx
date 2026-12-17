import { randomUUID } from "../lib/utils";
import { ComposerSelectControl } from "./chat/ComposerControl";
import { ComposerContextLabel } from "./ComposerContextLabel";
import { useAtomValue } from "@effect/atom-react";
import { shortcutLabelForCommand } from "../keybindings";
import { primaryServerKeybindingsAtom } from "../state/server";
import { pluginCatalogsAtom } from "../state/plugins";
import { PluginEnvironmentLaunchDialog } from "./plugins/PluginEnvironmentLaunchDialog";
import { pluginEnvironmentLaunchers } from "@t3tools/client-runtime/plugins";
import type { PluginAutoLaunchControl } from "./chat/usePluginAutoLaunch";
import type { PluginInput, EnvironmentId } from "@t3tools/contracts";
import { BoxIcon, PlusIcon, ScaleIcon } from "lucide-react";
import { Fragment, memo, useState } from "react";
import { T, useGT } from "gt-react";

import {
  handleHighlightedPinKeyDown,
  isPinnedSectionBoundary,
  useSetEnvironmentPinned,
} from "../hooks/useEnvironmentPin";
import { useOrderWhileOpen } from "../hooks/useOrderWhileOpen";
import { ADD_TO_MACHINE_LABEL_CLASS, type EnvironmentOption } from "./BranchToolbar.logic";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { ProjectPinButton } from "./ProjectPinButton";
import { useComposerMenuProps } from "./chat/composerEventScope";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectSeparator,
  SelectValue,
} from "./ui/select";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { textDirection } from "~/textDirection";

interface BranchToolbarEnvironmentSelectorProps {
  autoEnvironmentLabel?: string | undefined;
  onAutoEnvironment?: (() => void) | undefined;
  launchContext?: (() => PluginInput) | undefined;
  onLaunchAccepted?: ((input: PluginInput) => void) | undefined;
  /** Set while the draft's first send starts through a launcher instead of a machine. */
  autoLaunch?: PluginAutoLaunchControl | undefined;
  envLocked: boolean;
  environmentId: EnvironmentId;
  availableEnvironments: readonly EnvironmentOption[];
  onEnvironmentChange?: (environmentId: EnvironmentId) => void;
  onAddToMachine?: (() => void) | undefined;
}

// Action values cannot collide with server-minted environment IDs.
const AUTO_VALUE = "action:auto";
const ADD_MACHINE_VALUE = "action:add-machine";
const environmentValue = (id: EnvironmentId) => `env:${id}`;
const launcherValue = (launcher: { readonly pluginId: string; readonly viewId: string }) =>
  `plugin:${launcher.pluginId}:${launcher.viewId}`;

export const BranchToolbarEnvironmentSelector = memo(function BranchToolbarEnvironmentSelector({
  autoEnvironmentLabel,
  onAutoEnvironment,
  launchContext,
  onLaunchAccepted,
  autoLaunch,
  envLocked,
  environmentId,
  availableEnvironments,
  onEnvironmentChange,
  onAddToMachine,
}: BranchToolbarEnvironmentSelectorProps) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const setEnvironmentPinned = useSetEnvironmentPinned();
  const catalogs = useAtomValue(pluginCatalogsAtom);
  const launchers =
    launchContext && !envLocked
      ? pluginEnvironmentLaunchers(
          catalogs.find((row) => row.environmentId === environmentId)?.catalog,
        ).map((launcher) => ({ ...launcher, value: launcherValue(launcher) }))
      : [];
  const autoLaunchValue = autoLaunch ? launcherValue(autoLaunch.launcher) : null;
  const autoLaunchTitle = autoLaunch?.active ? autoLaunch.launcher.title : undefined;
  const [launch, setLaunch] = useState<{
    pluginId: string;
    viewId: string;
    context: PluginInput;
  } | null>(null);
  const composerFloatingLayerProps = useComposerMenuProps();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const shortcutLabel = shortcutLabelForCommand(keybindings, "composer.host");
  const pinShortcutLabel = shortcutLabelForCommand(keybindings, "thread.pin");
  const orderedEnvironments = useOrderWhileOpen(
    availableEnvironments,
    (env) => env.environmentId,
    open,
  );
  const activeEnvironment =
    availableEnvironments.find((env) => env.environmentId === environmentId) ?? null;

  const environmentItems = [
    ...launchers.map((item) => ({ value: item.value, label: item.title })),
    ...(onAutoEnvironment
      ? [{ value: AUTO_VALUE, label: autoEnvironmentLabel ?? gt`Auto balance` }]
      : []),
    ...orderedEnvironments.map((env) => ({
      value: environmentValue(env.environmentId),
      label: env.label,
    })),
    ...(onAddToMachine ? [{ value: ADD_MACHINE_VALUE, label: gt`Add to another machine` }] : []),
  ];

  // Match the xs control's height and padding: the composer strip has no min-height,
  // and its glass seam assumes that height even when this label is the only control.
  if (
    envLocked ||
    (onEnvironmentChange === undefined && onAddToMachine === undefined && launchers.length === 0)
  ) {
    const lockedRow = (
      <span
        className="inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 border border-transparent px-1.75 font-normal text-muted-foreground/70 text-sm sm:h-6 sm:text-xs"
        data-composer-context-control
      >
        <EnvironmentMachineIcon
          kind={activeEnvironment?.machine ?? "server"}
          className="size-3 shrink-0"
        />
        <ComposerContextLabel>
          <span dir={activeEnvironment ? textDirection(activeEnvironment.label) : undefined}>
            {activeEnvironment?.label ?? gt`Run on`}
          </span>
        </ComposerContextLabel>
      </span>
    );
    return (
      <SharedTooltipTrigger render={lockedRow} label={activeEnvironment?.label ?? gt`Run on`} />
    );
  }

  const triggerLabel = autoEnvironmentLabel ?? activeEnvironment?.label;
  return (
    <>
      <Select
        modal={false}
        open={open}
        onOpenChange={setOpen}
        value={
          autoLaunchTitle !== undefined && autoLaunchValue !== null
            ? autoLaunchValue
            : autoEnvironmentLabel
              ? AUTO_VALUE
              : environmentValue(environmentId)
        }
        onValueChange={(value) => {
          const launcher = launchers.find((item) => item.value === value);
          if (launcher && launcher.value === autoLaunchValue) {
            autoLaunch?.setActive(true);
          } else if (launcher && launchContext) {
            setLaunch({
              ...launcher,
              context: { ...launchContext(), requestId: randomUUID() },
            });
          } else if (value === ADD_MACHINE_VALUE) {
            onAddToMachine?.();
          } else if (value === AUTO_VALUE) {
            autoLaunch?.setActive(false);
            // Picking it while it is already the routing is the item's own click.
            if (!autoEnvironmentLabel) onAutoEnvironment?.();
          } else if (value?.startsWith("env:")) {
            const next = value.slice(4) as EnvironmentId;
            autoLaunch?.setActive(false);
            // Leaving a launcher for the machine the draft is already on changes no machine.
            if (autoEnvironmentLabel || next !== environmentId) onEnvironmentChange?.(next);
          }
        }}
        items={environmentItems}
      >
        <SharedTooltipTrigger
          render={
            <ComposerSelectControl
              size="xs"
              className="min-w-0 max-w-full"
              aria-label={gt`Run on`}
              data-composer-shortcut="composer.host"
              data-composer-context-control
            />
          }
          label={
            <>
              {autoLaunchTitle ?? autoEnvironmentLabel ?? activeEnvironment?.label ?? gt`Run on`}
              {shortcutLabel ? ` · ${shortcutLabel}` : null}
            </>
          }
        >
          {autoLaunchTitle !== undefined ? (
            <BoxIcon className="size-3 shrink-0" aria-hidden="true" />
          ) : autoEnvironmentLabel ? (
            <ScaleIcon className="size-3 shrink-0" aria-hidden="true" />
          ) : (
            <EnvironmentMachineIcon
              kind={activeEnvironment?.machine ?? "server"}
              className="size-3 shrink-0"
            />
          )}
          <ComposerContextLabel>
            <span dir={triggerLabel ? textDirection(triggerLabel) : undefined}>
              <SelectValue />
            </span>
          </ComposerContextLabel>
        </SharedTooltipTrigger>
        <SelectPopup
          alignItemWithTrigger={false}
          onKeyDown={(event) =>
            handleHighlightedPinKeyDown(
              event,
              keybindings,
              orderedEnvironments,
              (env) => env.environmentId,
              (env) => setEnvironmentPinned(env.environmentId, !env.pinned),
            )
          }
          {...composerFloatingLayerProps}
        >
          <SelectGroup>
            <SelectGroupLabel>
              <T>Run on</T>
            </SelectGroupLabel>
            {onAutoEnvironment && (
              <SelectItem
                value={AUTO_VALUE}
                onClick={() => {
                  if (autoEnvironmentLabel) onAutoEnvironment?.();
                }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <ScaleIcon className="size-3" aria-hidden="true" />
                  {autoEnvironmentLabel ?? gt`Auto balance`}
                </span>
              </SelectItem>
            )}
            {orderedEnvironments.map((env, index) => {
              const showPinnedBreak = isPinnedSectionBoundary(
                orderedEnvironments,
                index,
                (candidate) => candidate.pinned === true,
              );
              return (
                <Fragment key={env.environmentId}>
                  {showPinnedBreak ? <SelectSeparator /> : null}
                  <SelectItem
                    value={environmentValue(env.environmentId)}
                    data-pin-item-id={env.environmentId}
                    disabled={
                      onEnvironmentChange === undefined && env.environmentId !== environmentId
                    }
                  >
                    <span className="flex w-full min-w-0 items-center gap-1.5">
                      <EnvironmentMachineIcon kind={env.machine} className="size-3 shrink-0" />
                      <span className="min-w-0 flex-1 truncate" dir={textDirection(env.label)}>
                        {env.label}
                      </span>
                      <ProjectPinButton
                        name={env.label}
                        pinned={env.pinned === true}
                        shortcutLabel={pinShortcutLabel}
                        onToggle={() => setEnvironmentPinned(env.environmentId, !env.pinned)}
                      />
                    </span>
                  </SelectItem>
                </Fragment>
              );
            })}
            {launchers.map((launcher) => (
              <SelectItem key={launcher.value} value={launcher.value}>
                <span className="inline-flex items-center gap-1.5">
                  <BoxIcon aria-hidden="true" className="size-3" />
                  {launcher.title}
                </span>
              </SelectItem>
            ))}
            {onAddToMachine ? (
              <SelectItem value={ADD_MACHINE_VALUE}>
                <span className={ADD_TO_MACHINE_LABEL_CLASS}>
                  <PlusIcon aria-hidden="true" className="size-3" />
                  <T>Add to another machine</T>
                </span>
              </SelectItem>
            ) : null}
          </SelectGroup>
        </SelectPopup>
      </Select>
      {launch && (
        <PluginEnvironmentLaunchDialog
          environmentId={environmentId}
          pluginId={launch.pluginId}
          viewId={launch.viewId}
          context={launch.context}
          onClose={() => setLaunch(null)}
          {...(onLaunchAccepted ? { onAccepted: onLaunchAccepted } : {})}
        />
      )}
    </>
  );
});
