# `orm` workspace rules

`orm/` owns the shared Prisma schema, migrations, and generation scripts for
`dvibd`, `social`, and `message`. The apps are clients; they do not define
their own schema.

## Commands

Generate every app client after any schema change:

```bash
cd orm && npm run generate
```

Create and apply a local migration:

```bash
cd orm && npm run migrate -- --name <migration_name>
```

Apply migrations to a hosted database with an explicit environment value:

```bash
cd orm && DIRECT_URL="<session-pooler-url>" npm run migrate:deploy
```

`migrate:deploy` refuses to run without `DIRECT_URL` or `DATABASE_URL` in the
invoking shell. Never let it fall through to the local URL.

## Rules

- `prisma/schema.prisma` is the single source of truth.
- Track `prisma/migrations/` in git, including `migration_lock.toml`.
- Migrations contain DDL and deliberate data backfills only, never row dumps
  or demo content.
- `migrate dev` is local only. Never run it against a hosted database.
- Generated clients under each app's `src/server/generated` are not committed.
- After generating, typecheck every consumer:
  `cd dvibd && npm run typecheck`, `cd social && npm run typecheck`, and
  `cd message && npm run typecheck`.
