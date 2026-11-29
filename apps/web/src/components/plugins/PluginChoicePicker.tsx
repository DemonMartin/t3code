import {
  pluginChoiceCreateForm,
  pluginChoiceMatches,
  pluginCreatedChoice,
  pluginFormDefaults,
  pluginFormInput,
  pluginLaunchOptionList,
} from "@t3tools/client-runtime/plugins";
import type { PluginChoiceCreate, PluginChoiceOption, PluginInput } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon, GripVerticalIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import {
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import { requestConfirmDialog } from "~/confirmDialog";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxSearchInput,
} from "../ui/combobox";
import { Input } from "../ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export interface PluginChoiceCreator {
  readonly form: PluginChoiceCreate;
  /**
   * Runs one of the list's commands (the create command unless another is named) with the given
   * values. Resolves with what went wrong, or null.
   */
  readonly save: (input: PluginInput, command?: string) => Promise<string | null>;
}

/**
 * A list a plugin offers, as a searchable picker: each entry's label, its description beside it,
 * and a check on the current one. A plugin may also offer a form that adds an entry; the entry
 * the list gains from a save is picked for the user.
 */
export function PluginChoicePicker({
  label,
  value,
  choices,
  multiple = false,
  disabled = false,
  onPick,
  create,
  trigger,
  popupProps,
  children,
}: {
  /** The list's name: the trigger shows only the current entry, so this is what it is called. */
  label: string;
  value: string;
  choices: ReadonlyArray<PluginChoiceOption>;
  /**
   * Several entries can be picked: `value` and each pick are the picked values joined by
   * newlines, and the list stays open while the user picks.
   */
  multiple?: boolean;
  disabled?: boolean;
  onPick: (value: string) => void;
  create?: PluginChoiceCreator | undefined;
  /** The control the picker opens from, in the look of the place it sits in. */
  trigger: ReactElement;
  popupProps?: Partial<ComponentProps<typeof PopoverPopup>> | undefined;
  children: ReactNode;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  // The entry whose create form is open for editing; null while adding a new one.
  const [editing, setEditing] = useState<PluginChoiceOption | null>(null);
  // The order the user dragged into, shown until the plugin sends a new list.
  const [dragged, setDragged] = useState<{
    readonly order: ReadonlyArray<string>;
    readonly over: ReadonlyArray<PluginChoiceOption>;
  } | null>(null);
  const [manageError, setManageError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // The row being dragged and how far the pointer moved it.
  const [drag, setDrag] = useState<{ readonly value: string; readonly dy: number } | null>(null);
  const ordered =
    dragged === null || dragged.over !== choices
      ? choices
      : dragged.order.flatMap((entry) => choices.filter((choice) => choice.value === entry));
  const reorderable = create?.form.reorder !== undefined && query.trim() === "" && !disabled;
  // Rows with a grip and edit/remove buttons, and lists of names like repositories, need room
  // left for the entry's name and details.
  const managed =
    multiple ||
    create?.form.reorder !== undefined ||
    choices.some((choice) => choice.edit !== undefined || choice.removable === true);
  // The values offered when a save went out; the list's next new value is that save's entry.
  const offeredBeforeSave = useRef<ReadonlyArray<string> | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const pickedValues = multiple ? pluginLaunchOptionList(value) : [value];
  // In the order the list shows them, so a pick reads the same whichever entry was added last.
  const pickMany = (values: ReadonlyArray<string>) =>
    onPick(
      ordered
        .filter((choice) => values.includes(choice.value))
        .map((choice) => choice.value)
        .join("\n"),
    );
  const pickCreated = useEffectEvent((createdValue: string) =>
    multiple ? pickMany([...pickedValues, createdValue]) : onPick(createdValue),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- picks the entry the plugin's refreshed list gained from a save
  useEffect(() => {
    const created =
      offeredBeforeSave.current === null
        ? null
        : pluginCreatedChoice(offeredBeforeSave.current, choices);
    if (created === null) return;
    offeredBeforeSave.current = null;
    pickCreated(created.value);
  }, [choices]);

  const close = () => {
    setOpen(false);
    setQuery("");
    setCreating(false);
    setEditing(null);
    setManageError(null);
  };

  const moveTo = (entry: string, to: number) => {
    if (!create?.form.reorder) return;
    const order = ordered.map((choice) => choice.value);
    const from = order.indexOf(entry);
    const target = Math.max(0, Math.min(order.length - 1, to));
    if (from === -1 || from === target) return;
    const next = order.filter((value) => value !== entry);
    next.splice(target, 0, entry);
    setDragged({ order: next, over: choices });
    setManageError(null);
    void create.save({ ...create.form.input, order: next }, create.form.reorder).then((failure) => {
      if (failure === null) return;
      setDragged(null);
      setManageError(failure);
    });
  };

  const remove = async (choice: PluginChoiceOption) => {
    if (!create?.form.remove) return;
    const confirmed = await requestConfirmDialog(gt("Remove {entry}?", { entry: choice.label }), {
      variant: "destructive",
    });
    if (confirmed !== true) return;
    setManageError(null);
    const failure = await create.save(
      { ...create.form.input, value: choice.value },
      create.form.remove,
    );
    if (failure !== null) setManageError(failure);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true);
        else close();
      }}
    >
      <Tooltip>
        <TooltipTrigger
          render={<PopoverTrigger render={trigger} disabled={disabled} aria-label={label} />}
        >
          {children}
        </TooltipTrigger>
        <TooltipPopup side="top">{label}</TooltipPopup>
      </Tooltip>
      <PopoverPopup
        align="start"
        padding="none"
        width={managed ? "lg" : "sm"}
        initialFocus={searchRef}
        {...popupProps}
      >
        {creating && create ? (
          <PluginChoiceCreateForm
            create={create}
            editing={editing}
            onCancel={() => {
              setCreating(false);
              setEditing(null);
            }}
            onSaved={() => {
              // An edited entry keeps its place and stays picked if it was.
              if (editing === null)
                offeredBeforeSave.current = choices.map((choice) => choice.value);
              close();
            }}
          />
        ) : (
          <>
            <Combobox
              inline
              open
              items={ordered}
              filteredItems={pluginChoiceMatches(ordered, query)}
              filter={null}
              autoHighlight
              itemToStringLabel={(choice: PluginChoiceOption) => choice.label}
              isItemEqualToValue={(a: PluginChoiceOption, b: PluginChoiceOption) =>
                a.value === b.value
              }
              value={multiple ? null : (choices.find((choice) => choice.value === value) ?? null)}
              onValueChange={(choice) => {
                if (!choice) return;
                if (multiple) {
                  // A pick toggles the entry and leaves the list open for the next one.
                  pickMany(
                    pickedValues.includes(choice.value)
                      ? pickedValues.filter((entry) => entry !== choice.value)
                      : [...pickedValues, choice.value],
                  );
                  return;
                }
                close();
                if (choice.value !== value) onPick(choice.value);
              }}
            >
              <ComboboxSearchInput
                ref={searchRef}
                aria-label={gt("Search", { $context: "search field placeholder" })}
                placeholder={gt("Search", { $context: "search field placeholder" })}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <ComboboxEmpty>
                <T>No matches found.</T>
              </ComboboxEmpty>
              <div className="flex max-h-64 min-h-0 flex-col">
                <div ref={listRef} className="contents">
                  <ComboboxList>
                    {(choice: PluginChoiceOption) => (
                      <PluginChoiceRow
                        key={choice.value}
                        choice={choice}
                        picked={pickedValues.includes(choice.value)}
                        reorderable={reorderable}
                        offset={drag?.value === choice.value ? drag.dy : 0}
                        onDrag={(dy) => setDrag({ value: choice.value, dy })}
                        onDrop={(dy) => {
                          setDrag(null);
                          const rows = [
                            ...(listRef.current?.querySelectorAll<HTMLElement>(
                              "[data-choice-row]",
                            ) ?? []),
                          ];
                          const from = ordered.findIndex((entry) => entry.value === choice.value);
                          const height = rows[from]?.getBoundingClientRect().height ?? 28;
                          moveTo(choice.value, from + Math.round(dy / height));
                        }}
                        onStep={(step) =>
                          moveTo(
                            choice.value,
                            ordered.findIndex((entry) => entry.value === choice.value) + step,
                          )
                        }
                        onEdit={
                          create && choice.edit !== undefined && !disabled
                            ? () => {
                                setEditing(choice);
                                setCreating(true);
                              }
                            : undefined
                        }
                        onRemove={
                          create?.form.remove && choice.removable === true && !disabled
                            ? () => void remove(choice)
                            : undefined
                        }
                      />
                    )}
                  </ComboboxList>
                </div>
              </div>
              {manageError === null ? null : (
                <p role="alert" className="px-3 pb-2 text-destructive text-xs">
                  {manageError}
                </p>
              )}
            </Combobox>
            {create ? (
              <div className="flex border-border/60 border-t p-1">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => setCreating(true)}
                >
                  <PlusIcon aria-hidden />
                  {create.form.label}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </PopoverPopup>
    </Popover>
  );
}

/** A swallowed event: the row's own buttons must neither pick the entry nor close the list. */
const keepRow = (event: { stopPropagation: () => void; preventDefault: () => void }) => {
  event.stopPropagation();
  event.preventDefault();
};

function PluginChoiceRow({
  choice,
  picked,
  reorderable,
  offset,
  onDrag,
  onDrop,
  onStep,
  onEdit,
  onRemove,
}: {
  choice: PluginChoiceOption;
  picked: boolean;
  reorderable: boolean;
  /** How far the row is being dragged, in pixels. */
  offset: number;
  onDrag: (dy: number) => void;
  onDrop: (dy: number) => void;
  /** Moves the entry up (-1) or down (1) from the keyboard. */
  onStep: (step: number) => void;
  onEdit: (() => void) | undefined;
  onRemove: (() => void) | undefined;
}) {
  const gt = useGT();
  // The list cancels pointerdown to keep focus in its search field, which a drag library takes
  // as "not mine"; the handle captures the pointer itself, for mouse and touch alike.
  const start = useRef<number | null>(null);
  const dragging = offset !== 0;
  return (
    <div
      data-choice-row
      style={dragging ? { transform: `translateY(${offset}px)` } : undefined}
      className={cn("group/choice", dragging && "relative z-10 rounded-md bg-popover shadow-md")}
    >
      <ComboboxItem value={choice}>
        {reorderable ? (
          <button
            type="button"
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
              start.current = event.clientY;
            }}
            onPointerMove={(event) => {
              if (start.current === null) return;
              event.stopPropagation();
              onDrag(event.clientY - start.current);
            }}
            onPointerUp={(event) => {
              if (start.current === null) return;
              // The row picks its entry on pointer up; a drop is not a pick.
              keepRow(event);
              const dy = event.clientY - start.current;
              start.current = null;
              onDrop(dy);
            }}
            onPointerCancel={() => {
              start.current = null;
              onDrop(0);
            }}
            onKeyDown={(event) => {
              if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
              keepRow(event);
              onStep(event.key === "ArrowUp" ? -1 : 1);
            }}
            onClick={keepRow}
            aria-label={gt("Drag to reorder {entry}", { entry: choice.label })}
            className="-ms-1 flex size-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/60 hover:text-foreground active:cursor-grabbing"
          >
            <GripVerticalIcon aria-hidden className="size-3.5" />
          </button>
        ) : null}
        <span className="min-w-0 max-w-[60%] shrink-0 truncate">{choice.label}</span>
        {choice.description === undefined ? null : (
          <span className="ms-auto min-w-0 truncate text-muted-foreground text-xs">
            {choice.description}
          </span>
        )}
        {onEdit === undefined ? null : (
          <button
            type="button"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              keepRow(event);
              onEdit();
            }}
            aria-label={gt("Edit {entry}", { entry: choice.label })}
            className={cn(
              "flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground/70 hover:text-foreground",
              choice.description === undefined && "ms-auto",
            )}
          >
            <PencilIcon aria-hidden className="size-3" />
          </button>
        )}
        {onRemove === undefined ? null : (
          <button
            type="button"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              keepRow(event);
              onRemove();
            }}
            aria-label={gt("Remove {entry}", { entry: choice.label })}
            className={cn(
              "flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground/70 hover:text-destructive-foreground",
              choice.description === undefined && onEdit === undefined && "ms-auto",
            )}
          >
            <Trash2Icon aria-hidden className="size-3" />
          </button>
        )}
        <span className="flex size-3.5 shrink-0 items-center justify-center">
          {picked ? <CheckIcon aria-hidden /> : null}
        </span>
      </ComboboxItem>
    </div>
  );
}

function PluginChoiceCreateForm({
  create,
  editing,
  onCancel,
  onSaved,
}: {
  create: PluginChoiceCreator;
  /** The entry being edited: its values fill the form, and the save names it as `previous`. */
  editing: PluginChoiceOption | null;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const gt = useGT();
  const form = pluginChoiceCreateForm(create.form);
  const [draft, setDraft] = useState<PluginInput>(editing?.edit ?? {});
  const values = { ...pluginFormDefaults(form), ...draft };
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="flex flex-col gap-2.5 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        const filled = pluginFormInput(form, values);
        setInvalid(filled === null);
        if (filled === null) return;
        const input = editing === null ? filled : { ...filled, previous: editing.value };
        setSaving(true);
        setError(null);
        void create
          .save(input)
          .then((failure) => {
            if (failure === null) onSaved();
            else setError(failure);
          })
          .finally(() => setSaving(false));
      }}
    >
      <p className="font-medium text-sm">
        {editing === null ? create.form.label : gt("Edit {entry}", { entry: editing.label })}
      </p>
      {/* A long form (scripts, variables) scrolls inside the popup; its buttons stay in view. */}
      <div className="-mx-1 flex max-h-[min(30rem,calc(var(--available-height,60vh)-6.5rem))] flex-col gap-2.5 overflow-y-auto px-1">
        {form.fields.map((field, index) => (
          <label key={field.name} className="flex flex-col gap-1 text-muted-foreground text-xs">
            {field.label}
            {field.kind === "boolean" ? (
              <Switch
                size="sm"
                checked={values[field.name] === true}
                disabled={saving}
                onCheckedChange={(checked) =>
                  setDraft({ ...draft, [field.name]: Boolean(checked) })
                }
              />
            ) : field.kind === "select" ? (
              <select
                className="h-7 w-full rounded-md border bg-background px-2 text-foreground text-sm"
                required={field.required}
                disabled={saving}
                value={String(values[field.name] ?? "")}
                onChange={(event) => setDraft({ ...draft, [field.name]: event.target.value })}
              >
                {field.options?.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : field.kind === "multiline" ? (
              <Textarea
                size="sm"
                required={field.required}
                disabled={saving}
                value={String(values[field.name] ?? "")}
                onChange={(event) => setDraft({ ...draft, [field.name]: event.target.value })}
              />
            ) : (
              <Input
                size="sm"
                // Names and numbers; image fields are not offered in a list's form and read as text.
                type={field.kind === "number" || field.kind === "password" ? field.kind : "text"}
                step={field.kind === "number" ? "any" : undefined}
                autoFocus={index === 0}
                autoComplete="off"
                required={field.required}
                disabled={saving}
                value={String(values[field.name] ?? "")}
                onChange={(event) => setDraft({ ...draft, [field.name]: event.target.value })}
              />
            )}
          </label>
        ))}
      </div>
      {invalid ? (
        <p role="alert" className="text-destructive text-xs">
          <T>Complete the required fields with valid values.</T>
        </p>
      ) : error === null ? null : (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-1.5">
        <Button type="button" size="xs" variant="ghost" disabled={saving} onClick={onCancel}>
          {gt("Cancel")}
        </Button>
        <Button type="submit" size="xs" disabled={saving}>
          {gt("Save")}
        </Button>
      </div>
    </form>
  );
}
