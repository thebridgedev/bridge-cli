# Bridge Angular — The Look (bridge-angular 1.0)

You are making Bridge's pages look like part of an Angular app that uses `@nebulr-group/bridge-angular` 1.0: the sign-in pages (`BridgeAuthRoutes`), the plan pages (`BridgeBillingRoutes`), the team panel (`<bridge-team-panel>`), the profile menu, and every dialog and notice. They should take the app's fonts, colours, spacing and corners, with nobody restyling Bridge by hand. If Bridge is not set up in the project yet, do `bridge guide angular` (MCP: `get_integration_guide topic=integration framework=angular`) first.

## How the look works

- Bridge's pages render **inside the app's root component**, so they get what the global stylesheets give: the font, text size, text colour and background. On a page whose body is still in the browser's default serif, the package gives Bridge a system font stack instead.
- `provideBridge` adds Bridge's stylesheet by itself before the first render: structure and a default look. There is nothing to list in `angular.json`. Keep it (`styles: false` leaves it out, for headless use only).
- Every Bridge style is in a CSS cascade layer named **`bridge`**, so **the app's CSS wins** over it, whatever the specificity or load order, with no `!important`. The one exception is CSS the app put in a layer of its own declared before `bridge`.
- You restyle Bridge with the **`--bridge-*` tokens** (CSS custom properties) below, set in the app's **global** stylesheet (`src/styles.css`, or another file listed under `styles` in `angular.json`). They are the supported, stable way.
- **A component's own `styles` do not reach Bridge's elements**: Angular scopes them to that component. Write Bridge's tokens and rules in the global stylesheet. A custom property set on the app's own element (a wrapper with `--bridge-primary`) still reaches everything inside it.
- The controls you place in the app's own header (`<bridge-sign-out-button>`, `<bridge-profile-name>`) are plain elements that take `class` and `style`. Give them the class the app's own header links or buttons use, or an app with no global button styles shows a bare browser button. `<bridge-profile-menu>` is drawn with the tokens.

This is separate from the hosted page's branding in the Bridge dashboard (`bridge branding get`, MCP `get_branding`), which styles Bridge's own hosted page and emails, not the app's pages.

## Decide first

- **The developer asks for Bridge's default look:** leave the tokens alone and say so in one line.
- **The app has no styling of its own** (a fresh `ng new`, the browser's default styles): leave the tokens alone and tell the developer in one line that Bridge's default look is used. Ask once whether they have brand colours and a font; if they give exact values, set the tokens from them. Never pick a palette for them.
- **Otherwise:** match the app, as below. Leaving Bridge's default indigo in an app with a look of its own is the mistake this guide exists to prevent.

## Step 1: read the app's styling

Write down the values the app already uses. Look in this order:

1. **CSS custom properties** on `:root`, `html`, `body` or `[data-theme]` in the global stylesheets (`src/styles.css` or `.scss`, and every file under `styles` in `angular.json`): primary colour, backgrounds, text, muted text, borders, corners, fonts, shadows. Also `:host` variables on the root component.
2. **Tailwind:** v4 `@theme { … }` in the CSS (`--color-*`, `--radius-*`, `--font-*`, `--shadow-*`); v3 `tailwind.config.{js,ts}`. Then read the classes on one real button and one real input (`bg-emerald-500 rounded-xl px-4 py-2.5`): what the app uses beats what the config offers.
3. **A component library's tokens:** Angular Material (`--mat-sys-primary`, `--mat-sys-on-primary`, `--mat-sys-surface`, `--mat-sys-on-surface`, `--mat-sys-outline`, `--mat-sys-corner-*`, or the SCSS theme's palette), spartan/ui or other shadcn-style kits (`--primary`, `--primary-foreground`, `--background`, `--foreground`, `--muted-foreground`, `--border`, `--input`, `--radius`), PrimeNG (`--p-primary-color`, `--p-content-border-radius`), or a design-system package.
4. **Element rules:** `body { font-family; background }`, `button`, `input`, `a`. Note the border thickness and the shadows too.
5. **Dark mode:** a `.dark` class, `[data-theme="dark"]`, `@media (prefers-color-scheme: dark)` or a Material dark theme.

If the app's base look (its variables, the `body` font and background) sits in one component's `styles`, move it into the global stylesheet and tell the developer you did. Otherwise Bridge's pages open without it.

## Step 2: set the tokens

Set them in the global stylesheet, outside any `@layer`. Point at the app's own variables where it has them, so Bridge follows a later theme change:

```css
/* src/styles.css */
:root {
  --bridge-primary: var(--brand);
  --bridge-border: var(--line);
  --bridge-border-radius: var(--radius);
}
```

| The app's | Token |
|---|---|
| Primary colour (main button background) | `--bridge-primary` |
| Its hover shade | `--bridge-primary-hover` (default: primary, 15% darker) |
| Text on the primary colour | `--bridge-primary-fg` |
| A light tint of the primary (the active workspace) | `--bridge-primary-light` |
| Focus ring | `--bridge-input-focus` (default: primary) |
| Surfaces: dialogs, menus, panels, and the text on them | `--bridge-bg`, `--bridge-foreground` |
| Plan cards and the current-plan panel | `--bridge-card-bg` (default `--bridge-bg`) |
| Secondary text; subtle fills (tab tracks, hovers) | `--bridge-muted`; `--bridge-muted-bg` |
| Borders of inputs, tables, cards, secondary buttons | `--bridge-border` |
| Border thickness of inputs, buttons, cards, alerts | `--bridge-border-width` (default `1px`; table rows stay 1px) |
| Corners of inputs, buttons, alerts, dialogs | `--bridge-border-radius` (`0` for square) |
| Corners of cards (plan cards, settings cards, the open profile menu) | `--bridge-card-radius` (default 1.5 × `--bridge-border-radius`) |
| Input fill and text (set them for a dark theme) | `--bridge-input-bg`, `--bridge-input-fg` (default: the browser's field colours) |
| Spacing inside inputs and buttons | `--bridge-input-padding`, `--bridge-button-padding` |
| Page spacing and widths | `--bridge-auth-page-padding` (sign-in pages), `--bridge-billing-page-padding`, `--bridge-billing-page-width` (plan pages), `--bridge-profile-width` (profile page) |
| Space around messages and under a field's error | `--bridge-alert-spacing`, `--bridge-field-error-spacing` |
| Dialog backdrop (and the profile menu's phone sheet); the paywall's backdrop and panel | `--bridge-overlay`; `--bridge-paywall-bg`, `--bridge-paywall-panel-bg` |
| Heading, button and label weights | `--bridge-font-weight-heading`, `--bridge-font-weight-button`, `--bridge-font-weight-label` |
| Button and card shadows | `--bridge-button-shadow`, `--bridge-card-shadow` (`none` for a flat look) |
| Error colours | `--bridge-alert-error-bg`, `--bridge-alert-error-fg`, `--bridge-alert-error-border` |
| Success colours | `--bridge-alert-success-bg`, `--bridge-alert-success-fg`, `--bridge-alert-success-border` |
| Info colours | `--bridge-alert-info-bg`, `--bridge-alert-info-fg`, `--bridge-alert-info-border` |
| Warning colours | `--bridge-alert-warning-bg`, `--bridge-alert-warning-fg`, `--bridge-alert-warning-border` |
| A font only Bridge should use | `--bridge-font-family`, `--bridge-font-size` |

Bridge already inherits the body's font, text size and text colour: do not copy them into `--bridge-font-family` or `--bridge-font-size`. Text colour is not a token. A misspelt token is silently ignored: use the names in this table exactly.

**Tailwind v4.** Point at the theme variables. Spacing is one variable, `--spacing`:

```css
/* src/styles.css */
@import 'tailwindcss';

:root {
  --bridge-primary: var(--color-emerald-500);
  --bridge-primary-hover: var(--color-emerald-400);
  --bridge-primary-fg: var(--color-zinc-950);
  --bridge-border-radius: var(--radius-xl);
  --bridge-button-padding: calc(var(--spacing) * 2.5) calc(var(--spacing) * 4);
}
```

If a Tailwind variable resolves to nothing, Tailwind left it out because no class uses it: declare that theme block with `@theme static`. **Tailwind v3:** the same with `theme('colors.emerald.500')`, `theme('borderRadius.xl')`.

**Angular Material** (system tokens, Material 3):

```css
:root {
  --bridge-primary: var(--mat-sys-primary);
  --bridge-primary-fg: var(--mat-sys-on-primary);
  --bridge-bg: var(--mat-sys-surface);
  --bridge-card-bg: var(--mat-sys-surface-container);
  --bridge-foreground: var(--mat-sys-on-surface);
  --bridge-muted: var(--mat-sys-on-surface-variant);
  --bridge-border: var(--mat-sys-outline-variant);
  --bridge-border-radius: var(--mat-sys-corner-small);
  --bridge-card-radius: var(--mat-sys-corner-medium);
}
```

**shadcn-style kits** (recent versions hold whole colours; wrap older HSL triplets as `hsl(var(--primary))`):

```css
:root, .dark {
  --bridge-primary: var(--primary);
  --bridge-primary-fg: var(--primary-foreground);
  --bridge-bg: var(--background);
  --bridge-card-bg: var(--card);
  --bridge-foreground: var(--foreground);
  --bridge-muted: var(--muted-foreground);
  --bridge-muted-bg: var(--muted);
  --bridge-border: var(--border);
  --bridge-input-bg: var(--background);
  --bridge-input-fg: var(--foreground);
  --bridge-border-radius: var(--radius);
}
```

Use only the variables the app actually defines: a `var()` that points at nothing leaves Bridge's default in place.

**Dark mode.** Set the surface, border and input tokens under the app's own dark selector (or on `:root` when the app is always dark):

```css
.dark {
  --bridge-bg: var(--color-zinc-900);
  --bridge-card-bg: var(--color-zinc-900);
  --bridge-foreground: var(--color-zinc-100);
  --bridge-muted: var(--color-zinc-400);
  --bridge-muted-bg: var(--color-zinc-800);
  --bridge-border: var(--color-zinc-700);
  --bridge-input-bg: var(--color-zinc-950);
  --bridge-input-fg: var(--color-zinc-100);
}
```

A token set on a wrapper themes only that area (`<div style="--bridge-primary: #7c3aed">`).

## Step 3: only what the tokens do not cover

Write plain CSS in the global stylesheet, outside any `@layer`, against Bridge's classes and data attributes (`.bridge-btn-primary`, `[data-bridge-auth-form]`, `[data-bridge-plan-card]`, `[data-bridge-profile-avatar]`, `[data-current="true"]`, `[data-variant="error"]`). It wins without `!important`:

```css
/* src/styles.css */
.bridge-btn-primary { box-shadow: 4px 4px 0 var(--pop); }
.bridge-btn-primary:active { transform: translate(2px, 2px); }
```

Tailwind classes passed in a Bridge component's `class` input lose wherever Bridge sets the same property (Tailwind's layers come before `bridge`): use plain CSS there. Never copy Bridge's components into the app, edit their internals, or reach into them with `::ng-deep` or `ViewEncapsulation.None`. For a different page layout, take over one page with the app's own route before the `auth` route (`bridge guide angular sdk-auth`, MCP `get_integration_guide topic=auth framework=angular`). If the app needs something every app would want and no token has it, tell the developer it is missing rather than overriding Bridge's internals.

## Common mistakes

- Leaving Bridge's default indigo in an app that has its own primary colour.
- Setting the tokens in a component's `styles`: Angular scopes them, so Bridge's pages never see them.
- Restyling with `!important`, `::ng-deep` or deep selectors when a token exists.
- Setting tokens inside an `@layer` declared before `bridge`: they then lose.
- Copying colour values when the app has variables: point at the variables.
- `styles: false` in `provideBridge` to "start clean": the components then render as plain HTML.
