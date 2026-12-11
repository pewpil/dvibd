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

Apply migrations to a hosted database with `DIRECT_URL` from the invoking
shell:

```bash
cd orm && DIRECT_URL="<direct-connection-url>" npm run migrate:deploy
```

`migrate:deploy` requires `DIRECT_URL` and refuses to run without it.
`DATABASE_URL` is the pooled runtime URL the apps read at boot; it is not a
migration URL. Never let `migrate:deploy` fall through to the local URL.

## Upload cutover

`20261211081237_drop_upload_data` is a pre-production cutover, not a routine
schema edit. `20261210055459_upload_bytes_pgcrypto` briefly added the
`Upload.data` bytea column and this migration drops it.

A database that still has `Upload.data` bytes, or legacy `.uploads` or Netlify
Blobs objects, must export or backfill those objects to the configured storage
driver (local filesystem or Supabase Storage) under each row's `storageKey`, and
reconcile the matching `MessageAttachment` rows, before applying the drop.
Applying it first destroys the only copy of those bytes and leaves attachment
references dangling.

A fresh Prisma Postgres database has no legacy bytes. Local development and test
databases with metadata-only rows are disposable: clean those rows rather than
serving them. Do not add a migration that calls external storage; migrations
stay DDL plus deliberate SQL backfills.

## Rules

- `prisma/schema.prisma` is the single source of truth.
- Track `prisma/migrations/` in git, including `migration_lock.toml`.
- Migrations contain DDL and deliberate data backfills only, never row dumps
  or demo content.
- `migrate dev` is local only. Never run it against a hosted database.
- The `Upload` model is metadata-only: `storageKey`, `name`, `mimeType`,
  `sizeBytes`, and `extension`. Bytes live in the configured storage driver,
  never in Postgres.
- Legacy `.uploads` and Netlify Blobs objects are no longer read. Every upload
  read goes through the configured driver, local filesystem or Supabase
  Storage.
- Generated clients under each app's `src/server/generated` are not committed.
- After generating, typecheck every consumer:
  `cd dvibd && npm run typecheck`, `cd social && npm run typecheck`, and
  `cd message && npm run typecheck`.
