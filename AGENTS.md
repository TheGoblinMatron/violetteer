# Project guidance

## Product documentation

Before changing product behavior, data modeling, permissions, or user-facing UI:

1. Read `docs/product/README.md`.
2. Read the requirements document for the affected product area.
3. Treat requirements marked **Decided** as authoritative unless the user explicitly changes them.
4. Treat items marked **Proposed** or **Open** as design inputs, not settled requirements.
5. Keep official AVSA data, user-owned data, and community contributions distinct in both the data model and interface.
6. Report conflicts between requested work, existing behavior, and documented requirements instead of silently choosing one.
7. Update the affected product documentation when an approved behavior changes.

The existing application is a reference prototype and requirements laboratory. Do not assume its current frontend, API, or Prisma schema is the intended production architecture.

## Historical plans

Documents under `docs/superpowers/` describe particular designs and implementation plans. They are useful history, but `docs/product/` is the canonical description of current product intent.
