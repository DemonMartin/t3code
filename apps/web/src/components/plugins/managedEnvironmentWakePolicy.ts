/**
 * Why a stopped managed environment is started: the user sent a message or steer in one of its
 * threads (`send`), or asked for it outright (`explicit`). Its plugin is told, and may refuse
 * anything else shortly after it stopped the environment itself.
 */
export type ManagedWakeReason = "send" | "explicit";

// The only commands that start a stopped sandbox. Anything else (settle, snooze, archive, pin,
// titles, visit watermarks) fails as it would on any offline machine and catches up later.
const WAKING_COMMANDS: ReadonlyMap<string, ManagedWakeReason> = new Map([
  // Send and steer.
  ["environment-data:commands:thread:start-turn", "send"],
  // Rewind, cut out, and edit from here.
  ["environment-data:commands:thread:revert-checkpoint", "explicit"],
  ["environment-data:terminal:open", "explicit"],
]);

/**
 * Whether a command starts its stopped environment, and why: only an allowed command the user
 * gave in the thread on screen, so work on another sandbox's thread never starts that one.
 */
export function managedWakeReasonForCommand(input: {
  readonly label: string;
  readonly environmentId: string;
  readonly activeEnvironmentId: string | null;
  readonly userGesture: boolean;
}): ManagedWakeReason | null {
  if (!input.userGesture || input.environmentId !== input.activeEnvironmentId) return null;
  return WAKING_COMMANDS.get(input.label) ?? null;
}
