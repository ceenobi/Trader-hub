# Ownashop Design System

This guide records the shared visual language for the Ownashop client. Use it for
new screens and when touching existing UI; migrate older one-off values as part
of related work rather than restyling the app all at once.

The source of truth for theme tokens is
[`client/src/index.css`](./client/src/index.css). The client uses Tailwind CSS
4, Inter Variable, and shared UI primitives under `client/src/components/ui/`.

## Design principles

- **Use shadcn components first:** always build UI from the shadcn-style
  primitives in `client/src/components/ui/` (button, dialog/modal, select,
  formbox, data-table, table, tooltip, skeleton, etc.) before writing custom
  markup. Compose and extend them with `className` and design tokens; do not
  fork or re-style a primitive from scratch.
- **Clear and practical:** prioritize inventory, money, location, and status
  information over decoration.
- **Green means action or healthy:** use the brand green for primary actions;
  use status colors consistently for stock health.
- **Warm, restrained surfaces:** use white for primary content, pale gray-green
  for quiet areas, and warm cream sparingly to distinguish a secondary surface.
- **Responsive by default:** build the narrow layout first, then add columns and
  denser data presentation at wider breakpoints.
- **Accessible interaction:** provide visible keyboard focus, readable text,
  descriptive names for icon-only buttons, and adequate touch targets.

## Color palette

These values are defined in the first `@theme` block in
[`client/src/index.css`](./client/src/index.css). Tailwind exposes `--color-*`
tokens as utilities, for example `bg-brand-forest`,
`text-status-healthy`, and `border-border-soft`.

| Token | Value | Use |
| --- | --- | --- |
| `mainGreen` | `#2e8b57` | Primary Ownashop actions, emphasis, and focus rings |
| `brand-forest` | `#124a31` | Strong brand panels and primary location surfaces |
| `brand-forest-hover` | `#1b5b3e` | Hover surface for forest-green cards |
| `brand-soft` | `#e8f4ec` | Soft green icon and selected-state backgrounds |
| `mainBlack` | `#1f2a24` | Main text and headings |
| `softGray` | `#727e79` | Supporting text and labels |
| `mainGray` | `#6e6c6c` | Secondary neutral text |
| `lightGray` | `#292929` | Legacy dark neutral; prefer semantic text tokens for new UI |
| `border-soft` | `#dce4df` | Standard card, input, and divider borders |
| `surface-subtle` | `#f7f9f7` | Quiet backgrounds, table headers, and filters |
| `surface-warm` | `#f7ecdd` | Warm secondary cards and callouts |
| `warm-ink` | `#74431d` | Text and icons on `surface-warm` |
| `amberLight` | `#f8f1e8` | Existing pale amber surface |
| `status-healthy` / `status-healthy-bg` | `#167344` / `#e7f6ec` | Healthy stock text and background |
| `status-low` / `status-low-bg` | `#b34b00` / `#fff0e3` | Low-stock text and background |
| `status-out` / `status-out-bg` | `#a52b23` / `#fde9e8` | Out-of-stock text and background |

Use the text and background pair together for badges and status indicators.
Never rely on color alone to communicate a stock state; include a text label or
accessible equivalent.

The CSS also defines shadcn-style semantic variables such as `--background`,
`--foreground`, `--primary`, and `--border`, mapped to the Ownashop warm palette.
`--primary` is warm ink, not Ownashop green, so use `mainGreen` explicitly for
branded CTAs.

Dark mode is a first-class theme. `.dark` on `<html>` flips the semantic
variables and the ink/surface tokens (status colours get lighter text on darker
tints), while the brand greens keep their identity. The navbar toggle switches
light/dark and persists to `localStorage` under `ownashop-theme`; an inline script
in `index.html` applies it before first paint. Use `bg-card` (never `bg-white`)
for surfaces that should follow the theme, and keep translucent `bg-white/10`
overlays only on permanently dark brand panels.

## Typography

- **Body and data typeface:** Inter Variable (`font-sans`) for UI, tables, and
  numbers. Inter is the workhorse: it stays legible at the 12–14px sizes used in
  tables and forms.
- **Heading typeface:** Bricolage Grotesque Variable (`font-heading`) for
  `h1`–`h6` and card/dialog/sheet titles at the title role. Its warm, slightly
  quirky grotesque gives the interface an authored voice; Inter stays the
  workhorse for data and body.
- Both are self-hosted through Fontsource and imported by
  `client/src/index.css`; no external font request is made at runtime.
- **Page title:** usually `text-xl font-semibold`, increasing to
  `lg:text-2xl` or `lg:text-3xl` when the screen calls for it.
- **Section title:** `text-lg font-semibold`.
- **Body:** use `text-sm` for compact dashboard content and `text-base` for
  longer explanatory copy and form guidance.
- **Supporting labels:** `text-xs` or smaller only for secondary metadata;
  maintain sufficient contrast and avoid using tiny text for important data.
- Use `font-semibold` for emphasis. Reserve uppercase and letter spacing for
  short labels, not paragraphs.

### Typography rules

- **Two contexts:** headings, buttons, and navigation are "type for a moment"
  (personality); body, tables, and reading content are "type to live with"
  (comfort). Optimize each for its job.
- **Sizes:** 16px (`text-base`) is the floor for reading copy. Dense dashboard UI
  may use 14px (`text-sm`); never go below 12px for anything users must read.
- **Line height:** 1.5-1.7 for prose, 1.3-1.4 for table/UI text, 1.1-1.25 for
  headings.
- **Measure:** cap prose containers at roughly 65-75 characters
  (`max-w-prose` or a matching `max-w-*`).
- **Hierarchy:** vary at most two of size, weight, and color between adjacent
  levels; run the squint test and don't skip heading levels.
- **Numbers:** use `tabular-nums` for prices, quantities, totals, and numeric
  table columns so digits align.
- **Loading:** self-hosted WOFF2 variable fonts only, `font-display: swap`, a
  full system fallback stack, and a total font payload under 200KB per page.
- **Verify:** check at real sizes on a phone and desktop, and at 200% zoom.

### Role-based scale

The scale is defined in `client/src/index.css` (`--text-micro` … `--text-display-lg`) and is the only approved set of sizes:

| Role | Utility | Size / line height | Use |
| --- | --- | --- | --- |
| Micro | `text-micro` | 12 / 16 | Metadata that must stay legible; never smaller |
| Caption | `text-caption` | 13 / 18 | Secondary table and form hints |
| Body | `text-body` | 14 / 20 | Dense dashboard content (default) |
| Body large | `text-body-lg` | 16 / 24 | Reading copy and form guidance |
| Title | `text-title` | 18 / 24 | Card and section titles |
| Heading | `text-heading` | 24 / 30 | Page section headings |
| Display | `text-display` | 32 / 38 | Page titles and hero numbers |
| Display large | `text-display-lg` | 40 / 44 | Marketing-scale figures only |

Arbitrary sizes (`text-[40px]`, `text-[0.7rem]`, …) are legacy and must not be added to new UI.

## Layout and spacing

- Follow Tailwind's mobile-first breakpoints: `sm` 640px, `md` 768px, `lg`
  1024px, `xl` 1280px, and `2xl` 1536px.
- Use fluid grids such as `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`; avoid
  fixed-width page layouts.
- Dashboard pages commonly use a centered container with horizontal padding,
  e.g. `container mx-auto px-4`.
- Use Tailwind's standard spacing scale (`gap-3`, `gap-4`, `p-4`, `p-5`, `p-6`)
  rather than introducing arbitrary values without a clear need.
- The dashboard's `useIsMobile` helper currently uses a 576px JavaScript
  breakpoint. Use Tailwind breakpoints for CSS and keep that JS behavior in
  mind when changing responsive navigation.

## Surfaces and components

### Cards and panels

- Use `bg-white` for primary cards, with `border border-border-soft` and
  `rounded-2xl` (18px). `rounded-3xl` is legacy and must not be used for new
  cards.
- Common panel padding is `p-4` on compact screens and `sm:p-5` or `sm:p-6` on
  wider screens.

#### Radius, elevation, and density

- **Radius roles:** controls and inputs `rounded-xl` (14px), cards and overlays
  `rounded-2xl` (18px), badges/status chips `rounded-full`. Nothing else.
- **Elevation:** borders carry structure. `shadow-card` is for a single
  emphasized surface; `shadow-overlay` is for dialogs, popovers, and sheets.
  Never attach a colored glow to an element.
- **Density:** dashboard tables and lists use `text-body` with `py-2.5` rows;
  settings and forms use `text-body-lg` labels with 44px controls.
- **Spacing rhythm:** page sections `space-y-5`, card padding `p-5 sm:p-6`,
  in-card groups `space-y-3`, and 4px-grid Tailwind spacing only.- Use `surface-subtle` for quiet containers and `surface-warm` only when a
  secondary card needs visual distinction.
- Hover effects should preserve legibility: prefer color and border changes
  (`transition-colors`, `hover:bg-*`) over translating or scaling text-heavy
  cards.

### Buttons and links

- Always start from the shared shadcn-style primitives: `Button` for actions,
  `ButtonLink` for navigation, and the existing dialog/select/input components.
  Reach for raw HTML only when no primitive fits, and then match the primitive's
  height, radius, and focus treatment.
- Use `bg-mainGreen text-white` for the primary Ownashop action. Pair outline
  actions with a clear border and preserve visible focus styling.
- Pill buttons (`rounded-full`) suit primary dashboard actions; the shared
  button primitive otherwise uses a compact rounded rectangle.
- Make icon-only controls at least 44px square and give each an accessible
  label.

### Forms

- Keep labels visible above their fields; do not rely on placeholder text as a
  label.
- Use a consistent input height of at least 44px, rounded corners, and the
  `border-border-soft` token.
- Show validation feedback beside the relevant field or through the established
  form error pattern. Keep disabled, pending, and error states distinct.

### Tables and inventory data

- Use a table for dense inventory data on large screens and a stacked card
  presentation on small screens.
- Align numeric quantities and currency consistently. Use the existing
  `formatKobo` helper for stored kobo values; compact summaries should retain
  the naira symbol and make the scale (`k`, `m`) clear.
- Use the healthy, low, and out-of-stock semantic color pairs above and include
  a readable status label.

### Shared style helpers

- [`client/src/lib/status.ts`](./client/src/lib/status.ts) exports the stock and
  transfer status label/colour maps (`STOCK_TONE_CLASSES`,
  `STOCK_TONE_PANEL`, `STOCK_TONE_BAR`, `TRANSFER_STATUS_CLASSES`, and their
  labels). Import from it instead of redefining status colours per screen.
- [`client/src/lib/form-styles.ts`](./client/src/lib/form-styles.ts) exports
  `FIELD_CLASSES` for native `<input>`/`<select>` controls. It carries the
  `h-11`, `rounded-xl`, `border-border-soft`, and
  `focus-visible:ring-2 focus-visible:ring-mainGreen/30` treatment.
- Prefer the shadcn/Base UI primitives in `src/components/ui/` for new forms:
  `Label`, `Input`, `Textarea`, and `Select` (`SelectTrigger`, `SelectContent`,
  `SelectItem`, `SelectValue`), plus the `Field*` helpers for grouped fields.
  They already include focus rings, invalid/disabled states, and dark-mode
  variants; add only layout/size classes such as `h-11 w-full rounded-xl`.
  Wire Base UI `Select` into react-hook-form with `Controller`. Keep
  `FIELD_CLASSES` for existing native controls until they are migrated.

## Interaction and accessibility

- Provide a visible `focus-visible` ring for keyboard users. Use the existing
  shared button focus treatment where possible.
- Interactive targets should be at least 44px high/wide, with spacing between
  adjacent icon controls.
- Keep error and loading states explicit; do not display fabricated or
  success-shaped fallback data.
- Respect reduced-motion preferences. For simple dashboard interactions,
  color transitions are preferred over movement.

## Usage examples

```tsx
<section className="rounded-3xl border border-border-soft bg-white p-5 sm:p-6">
  <h2 className="text-lg font-semibold text-mainBlack">Stock summary</h2>
  <p className="mt-1 text-sm text-softGray">Current stock across locations</p>
</section>
```

```tsx
<span className="rounded-full bg-status-low-bg px-3 py-1 text-xs font-medium text-status-low">
  Low stock
</span>
```

## Maintaining consistency

1. Reuse an existing token or shared component before adding a new color or
   component style.
2. Add a token to `client/src/index.css` when a visual value is intentionally
   reused across screens, then document its semantic purpose here.
3. Keep screen-specific layout in the component; keep project-wide values in
   theme tokens.
4. When updating a screen, replace nearby duplicated arbitrary color values
   with the corresponding tokens without broad, unrelated restyling.
5. Verify the layout at mobile, tablet, laptop, and desktop widths.