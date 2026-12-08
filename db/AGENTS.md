# `db` service rules

Repository-wide standards live in the project root `AGENTS.md`.

## Scope

This is the local PostgreSQL service for the three Solid 2.0 apps. It has no
Node dependency, no build step, and no frontend framework. Only the commands
below and the Prisma rules in `orm/AGENTS.md` apply.

## Service

- `postgres:18-alpine`, container name `dvibd-db`.
- Host networking, listening on `127.0.0.1:3001` only.
- User `dvibd`, password `dvibd`, database `dvibd`.
- Data volume `dvibd_pg_data`. Local data is reproducible from the tracked
  migrations and seed scripts; it is not backed up.

The loopback-only listen address and the local placeholder credentials are
safe for development only. Never reuse them for a hosted database.

## Commands

Start the service:

```bash
cd db && docker compose up -d
```

Stop the service:

```bash
cd db && docker compose down
```

Stop and delete the data volume:

```bash
cd db && docker compose down -v
```

Check health:

```bash
cd db && docker compose ps
```

Follow logs:

```bash
cd db && docker compose logs -f
```
