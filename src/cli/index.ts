#!/usr/bin/env node
/**
 * The Mnemosyne CLI entrypoint. It wires the real process argv and console to the testable {@link run} command
 * runner, then exits with the returned code. Keeping the side effects here, and the logic in `commands.ts`, lets
 * the command surface be unit tested without spawning a subprocess, while the binary itself stays a single Node
 * process so its exit codes are never masked by a wrapper.
 */

import { run } from "./commands";

const io = {
  out(line: string): void {
    process.stdout.write(`${line}\n`);
  },
  err(line: string): void {
    process.stderr.write(`${line}\n`);
  },
};

run(process.argv.slice(2), io)
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 20;
  });
