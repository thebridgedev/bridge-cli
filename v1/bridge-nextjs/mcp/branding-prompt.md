# Bridge Next.js — The Look (bridge-nextjs 1.0)

You are making Bridge's pages look like part of a Next.js app (App Router) that uses `@nebulr-group/bridge-nextjs` 1.0: the sign-in pages (`<BridgeAuthRoutes>`), the plan pages (`<BridgeBillingRoutes>`), the team panel (`<TeamPanel>`), the account menu (`<ProfileMenu>`), and every dialog and notice. They should take the app's fonts, colours, spacing and corners, with nobody restyling Bridge by hand. If Bridge is not set up in the project yet, do `bridge guide nextjs` (MCP: `get_integration_guide topic=integration framework=nextjs`) first.

## How the look works

- Bridge's pages render **inside the app's root layout** (`app/layout.tsx`), so they get what the layout and its stylesheets give: the font (including a `next/font` class on `<html>` or `<body>`), text size, text colour and background. A stylesheet imported only by one page or a CSS module loads only with that page, so Bridge's pages never see it.
- `import '@nebulr-group/bridge-nextjs/styles'` in the root layout gives Bridge's components their structure and a default look. Keep it, and import it before the app's own global stylesheet (`./globals.css`).
- Every Bridge style is in a CSS cascade layer named **`bridge`**, so **the app's CSS wins** over it, whatever the specificity or load order, with no `!important`. The one exception is CSS the app put in a layer of its own declared before `bridge`.
- You restyle Bridge with the **`--bridge-*` tokens** (CSS custom properties) below, set in the app's global stylesheet. They are the supported, stable way.
- The controls you place in the app's own header or menus (`<SignOutButton>`, `<ProfileName>`) carry **no Bridge look**: they are plain elements that take `className` and `style`. Give them the class the app's own header links or buttons use, or an app with no global button styles shows a bare browser button.

This is separate from the hosted page's branding in Bridge (MCP `get_branding` / `update_branding`, CLI `bridge branding get` / `bridge branding update`), which styles Bridge's own hosted page and emails, not the app's pages.

## Decide first

- **The developer asks for Bridge's default look:** leave the tokens alone and say so in one line.
- **The app has no styling of its own** (the browser's default styles): leave the tokens alone and tell the developer in one line that Bridge's default look is used. Ask once whether they have brand colours and a font; if they give exact values, set the tokens from them. Never pick a palette for them. A fresh create-next-app project has a little styling of its own (`globals.css` with `--background`, `--foreground` and a dark-mode block, and a Geist font): match that.
- **Otherwise:** match the app, as below. Leaving Bridge's default indigo in an app with a look of its own is the mistake this guide exists to prevent.

## Step 1: read the app's styling

Write down the values the app already uses. Look in this order:

1. **CSS custom properties** on `:root`, `html`, `body` or `[data-theme]` in the global stylesheet (`app/globals.css`, or anything the root layout imports): primary colour, backgrounds, text, muted text, borders, corners, fonts, shadows.
2. **Fonts:** `next/font` in `app/layout.tsx` (`Geist({ variable: '--font-geist-sans' })` puts a variable on the body); the app's font is already inherited.
3. **Tailwind:** v4 `@theme { … }` or `@theme inline { … }` in `globals.css` (`--color-*`, `--radius-*`, `--font-*`, `--shadow-*`); v3 `tailwind.config.{js,ts}` (`theme`, `theme.extend`). Then read the classes on one real button and one real input (`bg-emerald-500 rounded-xl px-4 py-2.5`): what the app uses beats what the config offers.
4. **A component library's tokens:** shadcn/ui (`--primary`, `--primary-foreground`, `--background`, `--foreground`, `--muted-foreground`, `--border`, `--input`, `--radius`), Radix Themes, Chakra, Mantine, or a design-system package.
5. **Element rules:** `body { font-family; background }`, `button`, `input`, `a`. Note the border thickness and the shadows too.
6. **Dark mode:** a `.dark` class, `[data-theme="dark"]` or `@media (prefers-color-scheme: dark)`.

If the app's base look (its variables, the `body` font and background) sits in one page's stylesheet or a CSS module, move it into the global stylesheet the root layout imports, and tell the developer you did. Otherwise Bridge's pages, and every other page, open without it.

## Step 2: set the tokens

Set them in the app's global stylesheet, outside any `@layer`. Point at the app's own variables where it has them, so Bridge follows a later theme change:

```css
/* app/globals.css, imported by app/layout.tsx after Bridge's styles */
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
| Corners of cards (plan cards, settings cards) | `--bridge-card-radius` (default 1.5 × `--bridge-border-radius`) |
| Input fill and text (set them for a dark theme) | `--bridge-input-bg`, `--bridge-input-fg` (default: the browser's field colours) |
| Spacing inside inputs and buttons | `--bridge-input-padding`, `--bridge-button-padding` |
| Page spacing and widths | `--bridge-auth-page-padding` (sign-in pages), `--bridge-billing-page-padding`, `--bridge-billing-page-width` (plan pages), `--bridge-profile-width` (profile page) |
| Space around messages and under a field's error | `--bridge-alert-spacing`, `--bridge-field-error-spacing` |
| Dialog backdrop; the paywall's backdrop and panel | `--bridge-overlay`; `--bridge-paywall-bg`, `--bridge-paywall-panel-bg` |
| Heading, button and label weights | `--bridge-font-weight-heading`, `--bridge-font-weight-button`, `--bridge-font-weight-label` |
| Button and card shadows | `--bridge-button-shadow`, `--bridge-card-shadow` (`none` for a flat look) |
| Error colours | `--bridge-alert-error-bg`, `--bridge-alert-error-fg`, `--bridge-alert-error-border` |
| Success colours | `--bridge-alert-success-bg`, `--bridge-alert-success-fg`, `--bridge-alert-success-border` |
| Info colours | `--bridge-alert-info-bg`, `--bridge-alert-info-fg`, `--bridge-alert-info-border` |
| Warning colours | `--bridge-alert-warning-bg`, `--bridge-alert-warning-fg`, `--bridge-alert-warning-border` |
| A font only Bridge should use | `--bridge-font-family`, `--bridge-font-size` |

Bridge already inherits the body's font, text size and text colour: do not copy them into `--bridge-font-family` or `--bridge-font-size`. Text colour is not a token. Spell each token exactly as in the table: a misspelt one is silently ignored.

**A fresh create-next-app project** (Tailwind v4, `--background` and `--foreground` in `globals.css`):

```css
:root {
  --bridge-bg: var(--background);
  --bridge-card-bg: var(--background);
  --bridge-foreground: var(--foreground);
  --bridge-input-bg: var(--background);
  --bridge-input-fg: var(--foreground);
}
```

Its dark-mode block changes `--background` and `--foreground`, so the tokens follow.

**Tailwind v4.** Point at the theme variables. Spacing is one variable, `--spacing`:

```css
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

**shadcn/ui** (recent versions hold whole colours; wrap older HSL triplets as `hsl(var(--primary))`):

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

A token set on a wrapper themes only that area (`<div style={{ '--bridge-primary': '#7c3aed' } as React.CSSProperties}>`).

## Step 3: only what the tokens do not cover

Write plain CSS in the global stylesheet, outside any `@layer`, against Bridge's classes and data attributes (`.bridge-btn-primary`, `[data-bridge-auth-form]`, `[data-bridge-plan-card]`, `[data-current="true"]`, `[data-variant="error"]`). It wins without `!important`:

```css
.bridge-btn-primary { box-shadow: 4px 4px 0 var(--pop); }
.bridge-btn-primary:active { transform: translate(2px, 2px); }
```

Tailwind classes passed in a Bridge component's `className` lose wherever Bridge sets the same property (Tailwind's layers come before `bridge`): use plain CSS there. Never copy Bridge's components into the app or edit their internals. For a different page layout use the `frame` and `heading` props of `<BridgeAuthRoutes>` and `<BridgeBillingRoutes>` (from a client component), or take over one page (`bridge guide nextjs sdk-auth`). If the app needs something every app would want and no token has it, tell the developer it is missing rather than overriding Bridge's internals.

## Common mistakes

- Leaving Bridge's default indigo in an app that has its own primary colour.
- Setting the tokens in a CSS module or one page's stylesheet: the sign-in pages never load it.
- Restyling with `!important` or deep selectors when a token exists.
- Setting tokens inside an `@layer` declared before `bridge`: they then lose.
- Copying colour values when the app has variables: point at the variables.
- Forgetting the app's own element rules: `button { … }` or `input { … }` in the global stylesheet reach Bridge's buttons and inputs too, because the app's CSS wins. When they should not, scope them to the app's own markup (for example `button:not([class*='bridge-'])`) rather than fighting them with `!important`.
- Dropping Bridge's styles import to "start clean": the components then render as plain HTML.
