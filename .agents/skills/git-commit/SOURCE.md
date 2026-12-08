# Skill provenance: git-commit

- Upstream repository: https://github.com/github/awesome-copilot
- Upstream commit: `ddc1b0bf3722e2e08edf8178bf9a53b7b72f3268`
- Upstream path: `skills/git-commit/SKILL.md`
- Upstream status: community-contributed skill in the `github` organization
- License: MIT, see `LICENSE`
- Local status: adapted for this repository and tracked because the adapted
  form is not retrievable from upstream

## Why this directory is tracked

The upstream skill is retrievable from `github/awesome-copilot`. This local
version is not, because it changes the workflow and the message format. The
`.gitignore` exception tracks this directory. `skills-lock.json` records it
with `installMode: "tracked"`, and `scripts/install-skills.mjs` verifies its
hash without downloading it.

## Local changes

- Require an explicit commit request before running.
- Replace the Conventional Commits body and footer with this project's
  `Changes`, `Verification`, and `Notes` sections.
- Add the project's type and scope lists.
- Remove reading recent commit messages, because the historical style is not a
  template.
- Remove merge, rebase, cherry-pick, and revert handling. Stop and ask instead.
- Stage explicit paths only, and forbid `git add -A`, `git add .`, and
  `git add -u`.
- Forbid amend, `--no-verify`, history changes, push, and force push.
- Add the no-em-dash rule.
- Add the secret and generated-artifact exclusions.
