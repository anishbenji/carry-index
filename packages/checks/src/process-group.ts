import type { StdioOptions } from "node:child_process";
import { spawn } from "node:child_process";
import type { Readable } from "node:stream";

/** A command running as the leader of its own process group, with everything it starts in that group. */
export interface GroupProcess {
  /** The child's standard output, when `stdio` pipes it. */
  readonly stdout: Readable | null;
  /** The child's standard error, when `stdio` pipes it. */
  readonly stderr: Readable | null;
  /** The exit code, or the signal that ended the child; rejects when the command could not start. */
  readonly exited: Promise<number | NodeJS.Signals>;
  /**
   * Sends SIGINT to the whole group, whatever signal stopped the caller: Lighthouse's Chrome launcher starts Chromium
   * in a process group of its own, out of reach of a signal to this one, and closes it only when its Lighthouse
   * process gets SIGINT. A SIGTERM would end that process first and leave Chromium running. Harmless once the group
   * is gone or never started. `signal` replaces SIGINT for a group that needs another (a shell's background jobs
   * ignore SIGINT).
   */
  interrupt(signal?: NodeJS.Signals): void;
  /**
   * Waits up to `graceMs` for every process in the group to end, then kills what is left with SIGKILL. Resolves true
   * when the group ended on its own.
   */
  settle(graceMs: number): Promise<boolean>;
}

/** Signals the group led by `pid`; false once no process is left in it. */
function signalGroup(pid: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return false;
    // macOS answers EPERM for a group left with only exited processes not yet reaped: still there, nothing to stop.
    if (code === "EPERM") return true;
    throw error;
  }
}

/**
 * Starts `command` in a new process group, so `interrupt` and `settle` reach the processes it starts too: Lighthouse
 * CI runs each Lighthouse in a separate Node process, and signalling the CLI alone would leave those running. In its
 * own group the child no longer gets the terminal's Ctrl-C, so the caller must pass interruptions on.
 */
export function spawnGroup(
  command: string,
  args: readonly string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; stdio: StdioOptions },
): GroupProcess {
  const child = spawn(command, args, { ...options, detached: true });
  const exited = new Promise<number | NodeJS.Signals>((resolve, reject) => {
    child.once("error", reject);
    // Node sets exactly one of the two.
    child.once("exit", (code, signal) => resolve((code ?? signal) as number | NodeJS.Signals));
  });
  return {
    stdout: child.stdout,
    stderr: child.stderr,
    exited,
    interrupt(signal = "SIGINT") {
      if (child.pid !== undefined) signalGroup(child.pid, signal);
    },
    async settle(graceMs) {
      const pid = child.pid;
      if (pid === undefined) return true;
      for (const deadline = Date.now() + graceMs; signalGroup(pid, 0); ) {
        if (Date.now() >= deadline) {
          signalGroup(pid, "SIGKILL");
          return false;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return true;
    },
  };
}
