# Hackathon Experience — Open Mercato Developer Feedback

## Team: Logistiko Celny

---

## Module System

The module auto-discovery system is the strongest part of the platform. Dropping files into the right directory structure (`api/`, `backend/`, `data/`, `components/`) and having them automatically registered, routed, and wired into the app is a huge time-saver. We went from zero to a working API route in minutes — no boilerplate router config, no manual middleware setup.

The convention-over-configuration approach meant we spent time building features, not plumbing. `acl.ts`, `di.ts`, `setup.ts` — each file has a clear responsibility and the platform picks them up automatically.

## What Worked Well

**MikroORM integration**: Defining entities with decorators and running `yarn db:generate` to get migrations was smooth. The JSONB column support was essential for our use case — storing AI-extracted data and tariff trees without schema rigidity.

**API route conventions**: The `route.ts` pattern with named HTTP method exports (`GET`, `POST`, `PATCH`, `DELETE`) plus `metadata` for auth and `openApi` for docs is clean. Having routes auto-prefixed with the module name eliminates path conflicts.

**Multi-tenancy built-in**: Every entity gets `tenantId` and `organizationId` scoping out of the box. For a hackathon project this would normally be ignored, but having it from the start means our module is production-ready without retrofitting.

**UI primitives**: `Page`, `PageHeader`, `PageBody` from `@open-mercato/ui` gave us a consistent look immediately. The `apiCall` utility with typed responses saved us from writing fetch wrappers.

**Dark mode**: The app ships with a dark theme and all the CSS utility classes (`text-foreground`, `bg-muted`, `border-border`) are theme-aware. Our custom components just use the same classes and everything is consistent.

## Friction Points

**Build tooling complexity**: The monorepo uses Turbo for orchestration, and `yarn dev` runs `build:packages && watch:packages & sleep 3 && dev:app`. The initial `build:packages` step takes a while and appears to hang. `yarn build` can hang indefinitely — we learned to use `npx next build` directly from the app directory instead.

**Entity conventions differ from docs**: Entities in this codebase do NOT extend `BaseEntity` — they use raw MikroORM decorators with manual `id`, `createdAt`, `tenantId`, `organizationId` columns. We initially followed what we expected from standard MikroORM patterns and had to adjust.

**Migration generation side effects**: `yarn db:generate` generates migrations for ALL modules in the monorepo, not just the one you changed. After each run we had to clean up spurious snapshot and migration files from other modules and restore them with `git checkout`.

**Superadmin null organization**: The superadmin user has `auth.orgId = null`, which means any API route filtering by `organizationId` returns zero results for the superadmin. This is by design for cross-tenant access, but it's an easy trap — we had to make `organizationId` filters conditional in all our routes.

**`em.create()` requires `createdAt`**: MikroORM's `em.create()` in this codebase requires explicitly passing `createdAt: new Date()`. Without it, the field is undefined and the insert fails. This is not the default MikroORM behavior and caught us off guard.

## What We'd Suggest

1. **Document the entity pattern** — a "creating your first entity" guide showing the exact decorators and required columns would save new module developers significant time.
2. **Module-scoped migration generation** — a flag like `yarn db:generate --module=logistiko_celny` would avoid the cleanup dance.
3. **Faster dev startup** — the `build:packages` step could be skipped if `dist/` folders already exist and source hasn't changed.

## Overall

Open Mercato is a solid foundation for building business modules quickly. The auto-discovery system and built-in multi-tenancy are genuine multipliers. The friction is mostly in tooling and undocumented conventions — things that would smooth out with better onboarding docs. For a hackathon, the platform let us focus almost entirely on our domain logic (customs document processing) rather than infrastructure, which is exactly what a good framework should do.
