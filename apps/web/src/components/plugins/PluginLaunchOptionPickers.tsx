import { pluginLaunchOptionList, type PluginLaunchOption } from "@t3tools/client-runtime/plugins";
import { CloudIcon, FolderGit2Icon, GitBranchIcon, SlidersHorizontalIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { ComposerControl } from "../chat/ComposerControl";
import { useComposerMenuProps } from "../chat/composerEventScope";
import { ThreadDetailsControl } from "../chat/ThreadDetailsControl";
import { THREAD_DETAILS_PANEL_ICON_CLASS } from "../chat/threadDetailsPanelStyles";
import type { PluginLaunchOptionsControl } from "../chat/usePluginLaunchOptions";
import { ComposerContextLabel } from "../ComposerContextLabel";
import { PluginChoicePicker } from "./PluginChoicePicker";

const OPTION_ICONS = {
  environment: CloudIcon,
  repository: FolderGit2Icon,
  branch: GitBranchIcon,
  size: SlidersHorizontalIcon,
} as const;

/** What the picker shows: the picked entry, or for a list of several the first and how many more. */
function optionSummary(option: PluginLaunchOption, value: string): string {
  const labelOf = (entry: string) =>
    option.choices.find((choice) => choice.value === entry)?.label ?? entry;
  if (option.multiple !== true) return labelOf(value);
  const [first, ...rest] = pluginLaunchOptionList(value);
  if (first === undefined) return option.placeholder ?? option.label;
  return rest.length === 0 ? labelOf(first) : `${labelOf(first)} +${rest.length}`;
}

/** One picker per setting a draft's launcher offers, beside the Run on control it belongs to. */
export function PluginLaunchOptionPickers({
  control,
  displayMode = "toolbar",
}: {
  control: PluginLaunchOptionsControl;
  displayMode?: "toolbar" | "panel";
}) {
  const composerMenuProps = useComposerMenuProps();
  const panel = displayMode === "panel";
  return control.options.map((option) => {
    const value = control.values[option.name] ?? option.value;
    const { create } = option;
    const Icon = OPTION_ICONS[option.icon ?? "size"];
    return (
      <PluginChoicePicker
        key={option.name}
        label={option.label}
        value={value}
        choices={option.choices}
        multiple={option.multiple === true}
        onPick={(picked) => control.pick(option.name, picked)}
        create={
          create
            ? {
                form: create,
                save: (input, command) => control.create(option, input, command),
              }
            : undefined
        }
        trigger={
          panel ? (
            <ThreadDetailsControl part="select" />
          ) : (
            <ComposerControl size="xs" data-composer-context-control />
          )
        }
        popupProps={panel ? undefined : composerMenuProps}
      >
        <Icon
          aria-hidden
          className={cn("size-3 shrink-0", panel && THREAD_DETAILS_PANEL_ICON_CLASS)}
        />
        <ComposerContextLabel displayMode={displayMode}>
          {optionSummary(option, value)}
        </ComposerContextLabel>
      </PluginChoicePicker>
    );
  });
}
