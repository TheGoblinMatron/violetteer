# Violetteer design system

Mount one `DesignProvider` at the app root. It follows the system preference and accepts an explicit `mode` for tests. The [theme](../theme.ts) supplies root CSS variables, including for dialogs rendered outside the page.

## Visual language

- Use serif `page-title`, `section-title` and `panel-title` for headings. Choose heading levels by document structure. Use the system sans serif for data, controls and body text.
- Plum signals actions and selection. Evergreen backgrounds in dark mode keep photos distinct from the surrounding page. Leave plant photos and color samples unfiltered. Pair status colors with text or icons.
- Group related content with spacing and rules. Reserve shadows for elevated surfaces. The current navigation tab has one bottom rule. Keep keyboard focus visible independently of hover.
- [Shared CSS](system.css) lives in the `garden` cascade layer. Feature styles can override its defaults without increasing selector specificity.

## Controls and layout

- Import UI primitives from [index.ts](index.ts) and icons from [icons.ts](icons.ts). Features use a shared set of Lucide icons. [Base UI](overlays.tsx) provides keyboard navigation, focus management and positioning for dialogs, menus, popovers and tooltips. Add new primitives here before using them in a feature.
- Use `SearchField` with a descriptive `label` for live filtering. Pass `submitLabel` inside a search form to attach a submit button. Use `SwitchField` when a switch needs a separate label and description. The field links the description to the switch for assistive technology.
- Use `Avatar` with a name and optional image. Small avatars use one initial. Medium and large avatars use up to two. Use `InlineButton` for actions in a sentence and router links for destinations.
- Use `panel` for a surface with responsive padding. Use `panel panel-flush` for edge-to-edge content such as a form with a sticky footer. Keep spacing utilities in [spacing.css](spacing.css). Control styles live with [fields](fields.css), [actions and notices](actions.css), and [overlays](overlays.css).
- Use `className="neutral-action"` on Cancel and Back text buttons and links.
- Use `Button` with `variant="primary"` for the main action, `outline` for an alternative and `quiet` (the default) for low emphasis. Set `type="submit"` explicitly in forms. Use [native controls](controls.ts) for compact filters and multi-line choices.
- Use [labeled fields](fields.tsx) for forms. Labels stay visible above entered values. Use `autoFocus` on a single clear starting field. Inside a dialog the [focus helper](focus.ts) delegates to Base UI so the opener can regain focus. Use [ConfirmDialog](ConfirmDialog.tsx) for yes/no decisions with Cancel focused first.
- `Layout` applies `page-width` to the navigation and content (1280px maximum, with 16/24/32px outer gutters). Use `className="page-medium"` inside it for editors, settings and authentication (960px maximum). Other pages fill the default width.
- Use [useNotification](useNotification.tsx) for short action results in a page. Call `notify('Profile saved.')` for a confirmation or `notify(message, 'error')` for a failure. Call `notify(null)` when retrying. The latest result replaces the previous one. Success clears after five seconds. Errors stay until dismissed, replaced or the page changes. Keep field validation, loading states, retry controls and dialog feedback inline.
- Keep layout in feature CSS. Use `--ink`, `--muted`, `--plum`, `--surface`, `--inset`, `--wash` and `--stroke`. Add both modes and contrast coverage when introducing a color role. Swatches and print output preserve their actual colors.

## Verification

Run `npm run lint` to check the import boundary and `npm test` for palette contrast. Run `npm run dev:ui` and open [/test/design-system.html](../../test/design-system.html) on the Vite server for the interactive preview. Tab through the controls, hover each action and switch themes at narrow and wide widths. The preview uses no API or account data.

After `npm run build`, run `DESIGN_BROWSER=chromium node --test test/design-system-browser.test.ts` to check both sign-in buttons, registration, contrast, focus and account navigation in the production bundle. Repeat with `firefox` and `webkit`. Like the [offline browser tests](../../docs/offline-sync.md), this uses an existing `playwright-core` installation on the Node module path and matching browser binaries.
