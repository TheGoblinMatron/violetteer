# Violetteer

Violetteer is a reference prototype for African violet collectors to discover cultivars and manage collections and wishlists. The [product documentation](docs/product/README.md) describes the intended AVSA platform and collector experience. The prototype implements only part of that direction.

## Working with Codex

Start with [AGENTS.md](AGENTS.md) for the requirements map, code entry points, data safeguards and verification checklist. To request the [dependency review skill](.agents/skills/secure-installer/SKILL.md) directly, try this prompt.

> Use `$secure-installer` to review the locked dependencies before setup.

## Local setup

Use npm with Node.js 22.12+ on the 22.x line or Node.js 24. The API uses PostgreSQL. The frontend build and automated tests work without a database or credentials.

1. Review dependencies with the installation skill before running `npm run install:safe` from the repository root. The project blocks lifecycle scripts by default in `.npmrc`. The setup command runs `npm install` and rebuilds only the allowlisted packages. Review any lockfile changes.
2. For the API, copy `.env.example` to `.env` if absent. Point `DATABASE_URL` at a dedicated local PostgreSQL database. Check for a shell override before applying migrations. Keep credentials local.
3. With a new, empty development database, run `./node_modules/.bin/prisma migrate deploy` to apply the checked-in migrations, then `./node_modules/.bin/prisma generate` to generate the client. Skip seeding for normal setup. The seed script deletes existing data.
4. Start `npm run server` and `npm run dev -- --strictPort` in separate terminals. Open [localhost:5173](http://localhost:5173). The frontend calls the API at `http://localhost:3001`, and the API allows the frontend origin on port 5173.

Leave `RESEND_API_KEY` unset for local development. Verification and password reset links appear in the server console and should stay private. Leave `DO_SPACES_BUCKET` unset unless testing uploads with an isolated DigitalOcean Space. The prototype uploads public objects.

## Checks

| Command | Coverage |
| --- | --- |
| `npm test` | Node tests under `test/**/*.test.js` and the authorization helper smoke checks |
| `node scripts/test-auth-helpers.mjs` | Authorization helpers alone, with no dependency setup |
| `npm run build` | Vite production build of the frontend |
| `npm run lint` | Repository-wide ESLint checks, including existing violations |
| `./node_modules/.bin/prisma validate` | Prisma schema validation with `DATABASE_URL` set |

Keep database inspection scripts separate from automated tests. In particular, `test-prisma.js` reads and prints every plant.
