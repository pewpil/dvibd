---
name: git-commit
description: Create one structured Git commit when the user explicitly asks for a commit. Use when the user says "commit", "make a commit", or asks to commit specific changes. Do not use for a message-only draft, push, pull request, rebase, amend, or history changes.
license: MIT
compatibility: Requires Git.
allowed-tools: shell(git status:*), shell(git diff:*), shell(git add:*), shell(git restore:*), shell(git commit:*), shell(git log:*)
---

# Structured Git commit

Create one commit with the project's structured message. Run this skill only
when the user explicitly asks to create a commit. A request to edit files is
not a request to commit.

## Read first

Read `AGENTS.md > Version control`. That section is the source of truth. If it
differs from this skill, `AGENTS.md` wins.

## 1. Confirm the request

- Continue only when the user explicitly asks for a commit.
- If the user asks only for a commit message, write the message and stop.
  Do not stage or commit.
- If a merge, rebase, cherry-pick, or revert is in progress, stop and ask.
  This skill creates ordinary commits only.
- If there is nothing to commit, say so. Do not create an empty commit.
- If the user explicitly asks to split the work, repeat steps 2 through 7 for
  each commit. Each commit gets one logical change and its own message.

## 2. Inspect the change

Run these separately:

```bash
git status --short
git diff --staged
git diff
git diff --staged --name-only
```

Name the one logical change. If the worktree contains unrelated changes, stop
and ask the user which paths belong to this commit. Do not combine unrelated
changes.

## 3. Stage only the approved paths

Use explicit paths:

```bash
git add -- path/to/file
git add -- path/to/directory
```

Do not use `git add -A`, `git add .`, or `git add -u`. If a path is already
staged and does not belong, unstage it:

```bash
git restore --staged -- path/to/file
```

Before committing, inspect the staged paths:

```bash
git diff --staged --name-only
```

Never stage or commit:

- `.env` files, secrets, tokens, credentials, or private keys
- `dist/`, build output, or local database data
- generated Prisma clients under `src/server/generated`
- test reports or local tool state
- ignored skill contents, except the tracked local `git-commit` skill

## 4. Verify

Run the checks from `AGENTS.md` for every app the commit changes. Typical
commands:

```bash
cd dvibd && npm run typecheck && npm run lint && npm test
cd social && npm run typecheck && npm run lint && npm test
cd message && npm run typecheck && npm run lint && npm test
```

Do not claim a check passed unless it ran. If a check was not run, say so in
the message.

## 5. Write the message

Use exactly this structure:

```text
<type>(<scope>): <summary>

Changes:
- <what changed>

Verification:
- `<command>`: <result>

Notes:
- <follow-up or risk>
```

Header rules:

- `type` is one of `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`,
  `refactor`, or `test`.
- `scope` is one of `dvibd`, `social`, `message`, `orm`, `db`, `agents`,
  `skills`, `design`, or `repo`.
- `summary` is imperative, lowercase, has no trailing period, and stays
  within 72 characters.

Body rules:

- `Changes` lists the concrete files or behavior that changed.
- `Verification` lists each command that ran and its result. If no check ran,
  write `Verification: not run` and state why.
- `Notes` records follow-ups, risks, or `None.`
- Omit an empty section. Keep `Changes` and `Verification` in every commit.
- Use no em dash.

Example:

```text
feat(orm): add shared user schema and initial migration

Changes:
- add the User model to orm/prisma/schema.prisma
- generate clients for dvibd, social, and message
- add the initial migration

Verification:
- `cd orm && npm run generate`: passed
- `cd dvibd && npm run typecheck`: passed
- `cd social && npm run typecheck`: passed
- `cd message && npm run typecheck`: passed

Notes:
- local migration was not applied because Docker access is unavailable
```

## 6. Commit

Write the message to a temporary file so newlines are preserved:

```bash
msg_file="$(mktemp)"
cat > "$msg_file" <<'EOF'
<the message>
EOF
git commit -F "$msg_file"
rm -f "$msg_file"
```

Do not use `--amend`, `--no-verify`, `--all`, or paths after `git commit`.
If a hook fails, fix the cause, stage the corrected paths, and run the same
command again. Never amend the previous commit.

## 7. Verify and stop

```bash
git log -1 --stat
git status --short
```

Report the commit hash, subject, and committed paths. Stop. Do not push, open
a pull request, rebase, or change history.

## Safety rules

- Do not change Git configuration.
- Do not bypass hooks.
- Do not rewrite history.
- Do not push or force push.
- Do not commit anything the user did not ask to commit.
