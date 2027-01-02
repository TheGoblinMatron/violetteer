# Violetteer design system

Mount one `DesignProvider` at the app root. It follows the system preference and accepts an explicit `mode` for tests. The [theme](../theme.ts) supplies MUI defaults, state styles and root CSS variables, including for dialogs rendered outside the page.

- Import UI primitives from [index.ts](index.ts) and icons from [icons.ts](icons.ts). These explicit MUI adapters preserve the library's prop types, refs and keyboard behavior. Add new primitives here before using them in a feature.
- Use `className="neutral-action"` on Cancel and Back text buttons and links.
- Use a contained Button for the main action, outlined for an alternative and text for a low-emphasis action. Set `type="submit"` explicitly in forms. Use [native controls](controls.ts) for compact filters and multi-line choices.
- `Layout` applies `page-width` to the navigation and content (1280px maximum, with 16/24/32px outer gutters). Use `className="page-medium"` inside it for editors, settings and authentication (960px maximum). Other pages fill the default width.
- Use [useNotification](useNotification.tsx) for short action results in a page. Call `notify('Profile saved.')` for a confirmation or `notify(message, 'error')` for a failure. Call `notify(null)` when retrying. The latest result replaces the previous one. Success clears after five seconds. Errors stay until dismissed, replaced or the page changes. Keep field validation, loading states, retry controls and dialog feedback inline.
- Keep layout in feature CSS. Use `--ink`, `--muted`, `--plum`, `--surface`, `--inset`, `--wash` and `--stroke` or the corresponding palette values in `sx`. Add both modes and contrast coverage when introducing a color role. Swatches and print output preserve their actual colors.

Run `npm run lint` to check the import boundary and `npm test` for palette contrast. Run `npm run dev:ui` and open [/test/design-system.html](../../test/design-system.html) on the Vite server for the interactive preview. Tab through the controls, hover each action and switch themes at narrow and wide widths. The preview uses no API or account data.

After `npm run build`, run `DESIGN_BROWSER=chromium node --test test/design-system-browser.test.ts` to check both sign-in buttons, registration, contrast, focus and account navigation in the production bundle. Repeat with `firefox` and `webkit`. Like the [offline browser tests](../../docs/offline-sync.md), this uses an existing `playwright-core` installation on the Node module path and matching browser binaries.
