#!/usr/bin/env node
// Lanes guard between the tester agent and everyone else (architect and implementer).
//
// - The "tester" subagent only writes tests and criteria, and only inside its worktree
//   (the repo folder whose name ends in "-tester").
// - Any other agent doesn't touch tests or criteria, and doesn't write inside the
//   tester's worktree.
// - The tester is the subagent named "tester" or a session with AGENT_ROLE=tester
//   (AEQUO_ROL=tester is still accepted).
//
// The folder of the file being written decides (its repo is found by looking for ".git"),
// not the session's folder: the architect lives in the main folder and launches the
// tester on the worktree.
//
// Claude Code runs it before every Edit/Write/MultiEdit/NotebookEdit (see
// .claude/settings.json). Exiting with code 2 blocks the tool and returns stderr to the
// agent. It doesn't cover files written from Bash; the CI job "protected-tests" closes
// that path.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Adjust these patterns to the repo (paths relative to the root, with "/"). They must
// match the ones in the CI job "protected-tests".
const PROTECTED = [
  /\.spec\.ts$/, // unit and integration tests next to the code
  /^test\//, // e2e tests and test harnesses
  /^criteria\/[^_]/, // criteria (the _template.md file stays free)
];

const TESTER_AGENT = 'tester';

function repoRoot(file, fallback) {
  let folder = path.dirname(file);
  for (;;) {
    if (existsSync(path.join(folder, '.git'))) return folder;
    const parent = path.dirname(folder);
    if (parent === folder) return fallback;
    folder = parent;
  }
}

function block(message) {
  console.error(`Blocked: ${message}`);
  process.exit(2);
}

const input = JSON.parse(readFileSync(0, 'utf8'));
const session = path.resolve(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
const target = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
if (!target) process.exit(0);

const file = path.resolve(session, target);
const root = repoRoot(file, session);
const relative = path.relative(root, file).split(path.sep).join('/');
// AEQUO_ROL is the old name of the variable; it is still accepted.
const isTester =
  input.agent_type === TESTER_AGENT ||
  process.env.AGENT_ROLE === TESTER_AGENT ||
  process.env.AEQUO_ROL === TESTER_AGENT;

if (relative.startsWith('..')) {
  // Outside any repo (for example ../coordination): the tester doesn't write there.
  if (isTester) block('the tester only writes tests and criteria inside its worktree.');
  process.exit(0);
}

const isProtected = PROTECTED.some((p) => p.test(relative));
const inTesterWorktree = path.basename(root).endsWith(`-${TESTER_AGENT}`);

if (isTester && !inTesterWorktree) {
  block(
    `the tester only writes in its worktree (${path.basename(root)} isn't it). ` +
      'Use the absolute worktree path the architect gave you.',
  );
}
if (isTester && !isProtected) {
  block(
    `the tester only writes tests and criteria, not "${relative}". ` +
      'If the test needs new code, leave it red and describe it in your report.',
  );
}
if (!isTester && inTesterWorktree) {
  block(
    `"${relative}" is in the tester's worktree, where only the tester writes. ` +
      'If something is needed there, ask the architect.',
  );
}
if (!isTester && isProtected) {
  block(
    `"${relative}" is a test or a criterion and only the tester modifies it. ` +
      "Implement until the tests pass; if you think one is wrong, stop and explain why.",
  );
}
process.exit(0);
