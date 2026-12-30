# Violetteer

## Local setup

Use Node.js 24 or another version supported by the `engines` field in
`package.json`. Run `npm run install:safe` to install dependencies, run the
allowlisted build scripts, and generate the Prisma client. A plain `npm ci`
skips lifecycle scripts. Run `npx prisma generate` after it.

Copy `.env.example` to `.env` and set `DATABASE_URL` to a local PostgreSQL
database. Apply migrations with `npx prisma migrate deploy` before starting
the updated server. The Better Auth upgrade requires a nullable
`Account.idToken` column. Start the API with `npm run server` and the UI with
`npm run dev` in separate terminals.

Run `npm test` for offline tests and `npm run build` for the production bundle.
The Prisma CLI and application share the database URL. Only database operations
require credentials.

The npm overrides select patched versions of `effect` and `mysql2` where Prisma
7.10.1 pins earlier releases. Recheck both overrides on the next Prisma update.

## React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Babel](https://babeljs.io/) (or [oxc](https://oxc.rs) when used in [rolldown-vite](https://vite.dev/guide/rolldown)) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
