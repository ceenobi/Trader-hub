# Ownashop Design System

This guide records the shared visual language for the Ownashop client. Use it for
new screens and when touching existing UI; migrate older one-off values as part
of related work rather than restyling the app all at once.

The source of truth for theme tokens is
[`client/src/index.css`](./client/src/index.css). The client uses Tailwind CSS
4, Inter Variable for body/data, Urbanist Variable for headings and figures, and
shared UI primitives under `client/src/components/ui/`.

## Design direction: Ink & Lime

Ownashop is a working tool for Nigerian wholesalers and shop owners. The
interface should feel like a well-kept ledger: quiet off-white canvas, crisp
white cards, deep ink chrome, and one electric lime accent that points at what
matters — the active page, the primary action, a verified payment, a healthy
line on a chart.

- **Ink carries structure.** Headings, primary buttons, the sidebar, and one
  anchor KPI card per row are deep ink (`#14170f` / `#161a12`). This gives every
  screen a strong frame without adding more colours.
- **Lime is a pointer, not paint.** Electric lime (`#c9f227`) marks the active
  nav item, the first KPI icon, chart lines, progress rings, and the one dark
  card's emphasis. It is never body-text colour on white, and never a large
  background behind paragraphs.
- **White cards hold the numbers.** Most surfaces are `bg-card` with a quiet
  border and `shadow-card`. One dark `brand` tile per KPI row anchors the set;
  the rest stay white so the numbers carry the hierarchy.
- **Status colours keep their meaning.** Healthy / low / out-of-stock keep
  distinct tints and labels; lime does not replace them.

## Design principles

- **Use shadcn components first:** always build UI from the shadcn-style
  primitives in `client/src/components/ui/` (button, dialog/modal, select,
  formbox, data-table, table, tooltip, skeleton, segmented-control, stat-block)
  before writing custom markup. Compose and extend them with `className` and
  design tokens; do not fork or re-style a primitive from scratch.
- **Clear and practical:** prioritize inventory, money, location, and status
  information over decoration.
- **Ink means action; lime means emphasis:** primary actions use ink in light
  mode (off-white ink in dark mode). Lime highlights active state, progress, and
  verified status.
- **Warm, restrained surfaces:** white cards on a pale gray-green canvas;
  warm cream is reserved for distinct secondary surfaces such as price labels.
- **Responsive by default:** build the narrow layout first, then add columns and
  denser data presentation at wider breakpoints.
- **Accessible interaction:** provide visible keyboard focus, readable text,
  descriptive names for icon-only buttons, and adequate touch targets.

## Color palette

Tokens are defined in the first `@theme` block in
[`client/src/index.css`](./client/src/index.css). Tailwind exposes `--color-*`
tokens as utilities, for example `bg-ink-950`, `text-lime-ink`, and
`border-border-soft`.

### Core light mode

| Token | Value | Use |
| --- | --- | --- |
| `mainBlack` | `#14170f` | Main headings and primary text |
| `softGray` | `#626b60` | Supporting text and labels (5.6:1 on white) |
| `mainGray` | `#6b6f68` | Secondary neutral text |
| `lightGray` | `#1d221a` | Legacy dark neutral; prefer semantic text tokens |
| `mainGreen` | `#161a12` | Legacy alias now mapped to the ink action colour |
| `brand-forest` | `#161a12` | Strong ink panels (`bg-brand-forest`) |
| `brand-forest-hover` | `#262c20` | Hover surface for ink panels |
| `brand-soft` | `#edf5d3` | Pale lime tint for soft accents and selected states |
| `lime` | `#c9f227` | Electric accent: active nav, progress, chart line, dark-card icon |
| `lime-soft` | `#f0f7d8` | Quiet lime tint for icon chips and highlighted rows |
| `lime-ink` | `#14170f` | Text/icon colour placed on lime |
| `surface-subtle` | `#f1f3ee` | Quiet backgrounds, table headers, muted rows |
| `surface-warm` | `#fbf3e3` | Warm secondary cards and callouts |
| `warm-ink` | `#7a4a16` | Text and icons on `surface-warm` |
| `amberLight` | `#fbf3e4` | Existing pale amber surface |
| `border-soft` | `#e2e5dc` | Standard card, input, and divider borders |

### Ink ramp and chrome

| Token | Value | Use |
| --- | --- | --- |
| `ink-950` | `#10130d` | Darkest ink surfaces and text |
| `ink-900` | `#171b14` | Dark panels |
| `ink-700` | `#3a4237` | Strong secondary text |
| `ink-500` | `#626b60` | Muted neutral text |
| `ink-300` | `#a4ada0` | Placeholder and faint icon |
| `ink-200` | `#cdd3c8` | Dashed borders and quiet outlines |
| `ink-100` | `#e2e5dc` | Subtle dividers |
| `ink-50` | `#f3f5f0` | Softest neutral surface |
| `chrome` | `#171b14` | Dark sidebar and mobile nav header |
| `chrome-raised` | `#22271c` | Raised tiles on chrome |
| `chrome-border` | `#2a3022` | Dividers on dark chrome |
| `chrome-text` | `#c3cabc` | Primary text on dark chrome |
| `chrome-muted` | `#87917f` | Secondary text on dark chrome (5.3:1) |
| `chrome-lime` | `#c9f227` | Accent on dark chrome |

### Status colours

Use text and background pairs together for badges and indicators. Never rely on
colour alone to communicate a stock or payment state; include a readable label.

| Token | Value | Use |
| --- | --- | --- |
| `status-healthy` / `status-healthy-bg` | `#157a3f` / `#e4f6e9` | Healthy stock, paid, verified success |
| `status-low` / `status-low-bg` | `#b04a00` / `#fff0de` | Low stock, money owed, awaiting payment |
| `status-out` / `status-out-bg` | `#b3261e` / `#fde9e7` | Out of stock, failed, cancelled |

### Semantic theme variables

`index.css` defines shadcn-style semantic variables used by shared primitives:

- Light: `--background #f4f5f1`, `--foreground #14170f`, `--card #ffffff`,
  `--primary #161a12`, `--primary-foreground #ffffff`, `--secondary #eef0e9`,
  `--muted #eef0e9`, `--muted-foreground #626b60`, `--accent #edf5d3`,
  `--border #e2e5dc`, `--input #e6e9e1`, `--ring #161a12`.
- Sidebar: `--sidebar #171b14`, `--sidebar-foreground #c3cabc`,
  `--sidebar-primary #c9f227`, `--sidebar-accent #232a1b`,
  `--sidebar-accent-foreground #c9f227`, `--sidebar-border #262c1f`.
- Charts: `--chart-1 #9fcb1b`, `--chart-2 #161a12`, `--chart-3 #b04a00`,
  `--chart-4 #157a3f`, `--chart-5 #8a9186`.

Use semantic classes in new UI: `bg-primary text-primary-foreground` for the
primary button, `bg-card` for surfaces, `text-foreground` / `text-muted-foreground`
for text, `border-border` / `border-border-soft` for borders, and `ring-ring`
for focus. Never use `bg-white` for themed surfaces; use `bg-card`. Translucent
`bg-white/10` and `text-white` are allowed only on permanently dark panels
(`bg-ink-950`, `bg-chrome`, `bg-sidebar`) and in the `brand` StatBlock tone.

### Legacy aliases

Older screens still use `mainGreen`, `brand-forest`, and `brand-soft`. They have
been remapped so unmigrated screens stay coherent: `mainGreen` is the ink action
colour in light mode and lime in dark mode; `brand-forest` is ink; `brand-soft`
is a pale lime tint. Migrate to semantic or explicit `ink`/`lime` tokens when
touching a screen; do not add new uses of legacy names.

### Dark mode

Dark mode is a first-class theme. `.dark` on `<html>` flips the semantic
variables and ink/surface tokens while lime keeps its identity:

- `--background #0c0f0a`, `--card #151911`, `--foreground #eef1e8`,
  `--primary #eef1e8`, `--primary-foreground #12150e`, `--border #262d20`,
  `--ring #c9f227`, `--accent #232b1c`.
- Product tokens invert: `mainBlack` becomes `#eef1e8`, `softGray` `#9aa393`,
  `surface-subtle #1b2117`, `brand-forest #20261a`, `brand-soft #242c13`,
  `lime-soft #242c13`. The ink ramp keeps `ink-950/900` dark for dark panels and
  ink-on-paper tooltips, while `ink-700/500/300/200` lift to light values for
  quiet text, placeholders, and dashed borders; `text-ink-500` therefore passes
  AA in both themes without per-screen `dark:` overrides.
- Status text lightens on darker tints (`status-healthy #63d492` on `#11291b`,
  `status-low #f0a35e` on `#2c1f11`, `status-out #f0897f` on `#2c1513`). Solid
  `bg-status-out` buttons keep white text in light mode but switch to
  `dark:text-lime-ink` so the label stays readable on the lighter red.

The navbar toggle switches light/dark and persists to `localStorage` under
`ownashop-theme`; an inline script in `index.html` applies it before first
paint.

## Typography

- **Body and data typeface:** Inter Variable (`font-sans`) for UI, tables,
  forms, and supporting copy. It stays legible at the 12–14px sizes used in
  dense tables and forms.
- **Heading and figure typeface:** Urbanist Variable (`font-heading`) for
  `h1`–`h6`, card/dialog/sheet titles, KPI numerals, and the wordmark. Its
  geometric, slightly condensed forms give figures and headings a confident
  dashboard voice while Inter keeps data workable.
- Both are self-hosted through Fontsource and imported by `client/src/index.css`;
  no external font request is made at runtime.
- **Page title:** `font-heading text-2xl font-bold tracking-tight` (28px on
  large screens via `lg:text-[1.75rem]`). Do not add uppercase eyebrow labels
  above dashboard page titles; lead with the title and a one-line plain-language
  summary.
- **Section / card title:** `font-heading text-lg font-bold tracking-tight`.
- **KPI figure:** `font-heading` with `tabular-nums`, `text-[1.75rem]
  font-bold tracking-tight` in `StatBlock`.
- **Body:** `text-body` (14px) for compact dashboard content, `text-body-lg`
  (16px) for reading copy and form guidance.
- **Supporting labels:** `text-caption` (13px) or `text-micro` (12px) for
  secondary metadata; never go below 12px for anything users must read.
- Use `font-semibold` for emphasis. Reserve uppercase and letter spacing for
  short table headers and tiny chrome labels, not paragraphs.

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

The scale is defined in `client/src/index.css` (`--text-micro` … `--text-display-lg`) and is the approved set of sizes:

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

Arbitrary sizes (`text-[40px]`, `text-[0.7rem]`, …) are legacy and must not be added to new UI. KPI figures in `StatBlock` are the only approved `text-[1.75rem]` exception.

## Layout and spacing

- Follow Tailwind's mobile-first breakpoints: `sm` 640px, `md` 768px, `lg`
  1024px, `xl` 1280px, and `2xl` 1536px.
- Use fluid grids such as `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`; avoid
  fixed-width page layouts. Dashboard KPI rows are `sm:grid-cols-2 xl:grid-cols-4`.
- Dashboard pages commonly use a centered container with horizontal padding,
  e.g. `container mx-auto px-4 pb-8`.
- Use Tailwind's standard spacing scale (`gap-3`, `gap-4`, `p-4`, `p-5`, `p-6`)
  rather than introducing arbitrary values without a clear need. Sections are
  `space-y-5`.
- Dashboard shell: the dark sidebar is fixed at `lg:w-50` (expanded) or `lg:w-12`
  (collapsed); the light translucent top bar and main margin use matching
  `lg:left-50`/`lg:ml-50` (or `12`) offsets. Keep those three in sync when
  changing sidebar width. On mobile, a fixed bottom nav (`Footer` + `Drawer`)
  sits above the safe-area inset.
- The dashboard's `useIsMobile` helper currently uses a 576px JavaScript
  breakpoint. Use Tailwind breakpoints for CSS and keep that JS behavior in
  mind when changing responsive navigation.

## Surfaces and components

### Cards and panels

- Primary cards use `bg-card border border-border-soft rounded-2xl shadow-card`
  (white in light mode, elevated ink in dark). Use `rounded-3xl` only on legacy
  surfaces; do not introduce it for new cards.
- Common panel padding is `p-5 sm:p-6` on page-level cards and `p-4`/`p-5` on
  compact tiles.
- Page-level cards use `font-heading` titles with a supporting `text-caption`
  line in `text-softGray`; actions sit at the top right as pill outline buttons
  or lime/ink arrows.
- For dark anchor panels use `bg-ink-950 text-white` (or `bg-brand-forest`) with
  `border-ink-950`; in dark mode `StatBlock tone="brand"` uses `bg-chrome` so it
  still separates from the page.

#### Radius, elevation, and density

- **Radius roles:** pills for buttons, search fields, selects, segmented
  controls, and status chips (`rounded-full`); inputs/textareas `rounded-xl`
  (12px); tiles, dialogs, and cards `rounded-2xl` (18px); small icon chips
  `rounded-xl`. Nothing larger.
- **Elevation:** borders carry structure. `shadow-card` is for cards and tiles;
  `shadow-overlay` is for dialogs, popovers, sheets, and chart tooltips. Never
  attach a colored glow to an element.
- **Density:** dashboard tables use `text-body` with 64px rows on desktop
  (`h-16`), compact cards on mobile; settings and forms use `text-body-lg`
  labels with 44px controls.
- **Spacing rhythm:** page sections `space-y-5`, card padding `p-5 sm:p-6`,
  in-card groups `space-y-3`, and Tailwind's 4px spacing scale.
- Hover effects should preserve legibility: prefer color and border changes
  (`transition-colors`, `hover:bg-muted`) over translating or scaling text-heavy
  cards.

### StatBlock (KPI tiles)

`src/components/ui/stat-block.tsx` is the standard metric tile. Props:
`label`, `value`, `hint`, `icon` (Lucide icon in a 40px tinted chip), `tone`,
and `action` (usually a round arrow link to the detail screen).

- Tones: `neutral` (white card, lime-soft icon chip), `brand` (ink card with lime
  icon chip and white/lime text — use once per KPI row to anchor it), `healthy`,
  `low`, `warm`, and `negative` (loss value/hint in `status-out`) for white cards
  with the matching tinted icon chip. `brand` uses `bg-chrome` in dark mode so it
  still separates from the dark canvas.
- The icon and arrow action sit on the top row; the label and Urbanist figure
  below; hint text explains the number in trader language ("4 open invoices ·
  'book me down'"). Delta chips go in the hint slot (`bg-lime text-lime-ink` up,
  `bg-status-out text-white` down).
- If a KPI needs a sparkline or sub-widget, use the tile's `children` slot
  rather than inventing a second card style.

### StatStrip (KPI row)

`src/components/ui/stat-strip.tsx` wraps a row of `StatBlock`s so it adapts
instead of stacking:

- Below `sm` the tiles scroll horizontally with snap points; each tile is at
  least 256px wide (`min-w-64`) so the next card peeks in and advertises the
  scroll. The row bleeds to the screen edge (`-mx-4 px-4`) inside the standard
  page padding, hides the scrollbar, and sets `tabIndex=0` only while it can
  actually scroll, so keyboard users can scroll it but desktop users get no
  extra tab stop.
- From `sm` up it is a normal grid: pass `columns` (2, 3, or 4) and override
  with `className` when a page uses a different breakpoint rhythm.
- Use it for every summary row of KPI tiles. Do not put long copy or a second
  interactive card inside a strip; if a row is not glanceable, it is not a
  strip.

### Buttons and links

- Always start from the shared shadcn-style primitives: `Button` for actions,
  `ButtonLink` for navigation, and the existing dialog/select/input components.
  Reach for raw HTML only when no primitive fits, and then match the primitive's
  height, radius, and focus treatment.
- Buttons are pills (`rounded-full`). Primary action: `variant="default"`
  (`bg-primary text-primary-foreground`, ink in light / off-white in dark).
  Secondary/outline: `variant="outline"` (`bg-card border-border-soft`).
  Ghost: `variant="ghost"` for icon-only controls.
- `SegmentedControl` (`segmented-control.tsx`) is the pill period/filter switch:
  selected pill is ink with white text in light mode, off-white with ink text in
  dark mode; unselected items are `text-softGray` with a subtle hover fill.
- Reserve lime backgrounds for the single highest-intent CTA inside dark panels
  (`bg-lime text-lime-ink`), active nav indicators, and progress highlights.
- Make icon-only controls at least 44px square (`size-11`) and give each an
  accessible label via `aria-label`.

### Shell: sidebar, navbar, footer

- **Sidebar (`sidebar.tsx`)** is permanently dark (`bg-sidebar` with
  `text-sidebar-foreground`). Active item: raised `bg-sidebar-accent`, lime text
  and icon, and a 3px lime bar on the left edge. Group labels are 12px uppercase
  `text-micro text-chrome-muted`; separators are `border-white/[0.06]`. The bottom plan tile
  is `bg-white/[0.04] border-white/10` with a lime status dot, plan name, trial
  summary, and a lime "Manage plan" link.
- **Navbar (`navbar.tsx`)** is a light translucent bar (`bg-background/85` with
  `backdrop-blur` and `border-border-soft`). It shows business name + "Welcome
  back" greeting on the left, and on the right: 44px round outline theme toggle,
  notifications dialog (with a lime dot unread indicator), `RoleBadge`, and an
  outline pill "Sign out".
- **Footer/Drawer (`footer.tsx`, `drawer.tsx`)** power the mobile bottom nav.
  Active tab gets a short lime top bar and ink text; `Menu` opens a bottom sheet
  (light card in both themes) with profile header, grouped link cards with icon
  chips, and Account links (Settings, Log out).
- **Mobile nav header** for marketing/auth uses the same lime mark and ink
  wordmark; keep the header 64px high with 44px controls.

### Forms

- Keep labels visible above their fields; do not rely on placeholder text as a
  label.
- Inputs and selects are 44px high with pill shape (`rounded-full`) in search
  and filter bars; form fields are `rounded-xl`. All use `bg-card` and
  `border-border-soft`.
- Show validation feedback beside the relevant field or through the established
  form error pattern. Keep disabled, pending, and error states distinct.
- `FormSelect` and `Select` already carry pill/rounded tokens and the focus ring;
  pass only width/layout classes.

### Tables and inventory data

- `DataTable` renders a rounded card (`rounded-2xl border bg-card shadow-card`)
  with a compact uppercase header (`bg-surface-subtle/70`, 11px semibold), 64px
  desktop rows, and a `hover:bg-surface-subtle/60` row state. Mobile rows become
  stacked cards inside the same rounded container.
- Align numeric quantities and currency consistently. Use the existing
  `formatKobo` helper for stored kobo values; compact summaries should retain
  the naira symbol and make the scale (`k`, `m`) clear.
- Use the healthy, low, and out-of-stock semantic color pairs above and include
  a readable status label.
- Bold lead figures in tables (names, amounts) with `font-semibold
  text-mainBlack`; supporting metadata uses `text-softGray` and `text-micro`.

### Charts and data viz

- Concrete, labelled charts beat decorative sparklines: show the period total
  and the best point in text beside the chart, label the axis ticks in HTML so
  they stay crisp, and mark the current bucket.
- The dashboard sales trend uses an SVG line/area in lime (`var(--color-lime)`)
  with a soft lime gradient fill, faint horizontal gridlines
  (`--color-border-soft`), a ringed dot per bucket, and an ink (light) / white
  (dark) tooltip for the current point. Provide `role="img"` or a descriptive
  `aria-label` and a text summary for screen readers.
- Progress rings use `conic-gradient(var(--color-lime) …)` on a
  `surface-subtle` track with the percentage printed inside; progress bars use
  status tokens (healthy/low/out) for stock and lime for positive progress.

### Email templates

Transactional email lives in `server/src/libs/email-templates.ts` and follows the same
Ink & Lime direction, constrained by email clients:

- Table layout and inline styles only, with literal hex values: email cannot load
  `index.css`. The tokens are mirrored in the `ink` object there; change both when a
  brand colour moves.
- Off-white canvas `#f4f5f1`, a white 600px sheet with a `#e2e5dc` border and 16px radius,
  a 4px lime `#c9f227` edge, and an ink `#171b14` letterhead with the white Ownashop
  wordmark beside a lime mark.
- Type uses Urbanist/Inter stacks with system fallbacks (recipients rarely have the
  fonts): 24px bold titles, 15px/25 body in `#3a4237`, 13px muted `#626b60` small print.
- The primary action is an ink pill (`#161a12`, white label, `999px` radius) that goes
  full-width below 480px; one-time codes sit in a lime-soft `#f0f7d8` slip with a
  `#dceba8` border.
- Money keeps the app's ledger habit: a `#f3f5f0` block with muted labels, right-aligned
  ink figures, hairline `#e2e5dc` rules, and the decisive number last in bold Urbanist.
  Bank-transfer details use the warm `#fbf3e3` surface with `#7a4a16` labels.
- Lime is never text on white; status tints keep their meaning (the deadline callout uses
  the low-stock tint). Customer-facing emails drop the account-security footer note.

### Shared style helpers

- [`client/src/lib/status.ts`](./client/src/lib/status.ts) exports the stock and
  transfer status label/colour maps (`STOCK_TONE_CLASSES`,
  `STOCK_TONE_PANEL`, `STOCK_TONE_BAR`, `TRANSFER_STATUS_CLASSES`, and their
  labels). Import from it instead of redefining status colours per screen.
- [`client/src/lib/form-styles.ts`](./client/src/lib/form-styles.ts) exports
  `FIELD_CLASSES` for native `<input>`/`<select>` controls. It carries the
  `h-11`, `rounded-xl`, `border-border-soft`, and focus ring treatment.
- Prefer the shadcn/Base UI primitives in `src/components/ui/` for new forms:
  `Label`, `Input`, `Textarea`, and `Select` (`SelectTrigger`, `SelectContent`,
  `SelectItem`, `SelectValue`), plus the `Field*` helpers for grouped fields.
  They already include focus rings, invalid/disabled states, and dark-mode
  variants; add only layout/size classes such as `h-11 w-full rounded-full`.
  Wire Base UI `Select` into react-hook-form with `Controller`. Keep
  `FIELD_CLASSES` for existing native controls until they are migrated.

## Interaction and accessibility

- Provide a visible `focus-visible` ring for keyboard users (`outline-none
  focus-visible:ring-2 focus-visible:ring-ring` or the primitive's built-in
  ring). Never remove focus styling without replacing it.
- Interactive targets should be at least 44px high/wide, with spacing between
  adjacent icon controls.
- Keep error and loading states explicit with `Skeleton`, disabled buttons, and
  `sonner` toasts; do not display fabricated or success-shaped fallback data.
- Empty states use the shared `EmptyState` primitive
  (`src/components/ui/empty-state.tsx`): a 56px lime icon chip, a title in
  Urbanist, one line of trader-language copy, and at most one primary or clear
  action. Do not reintroduce illustration images for list empty states.
- Respect reduced-motion preferences (`index.css` reduces all animation and
  transition durations to 0.01ms). For simple dashboard interactions, color
  transitions are preferred over movement.

## Usage examples

```tsx
<section className="rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6">
  <h2 className="font-heading text-lg font-bold tracking-tight text-mainBlack">
    Stock summary
  </h2>
  <p className="mt-0.5 text-caption font-medium text-softGray">
    Current stock across locations
  </p>
</section>
```

```tsx
<span className="rounded-full bg-status-low-bg px-2.5 py-1 text-micro font-semibold text-status-low">
  Running low
</span>
```

```tsx
<StatBlock
  action={<Link aria-label="View payments" to="/dashboard/payments">…</Link>}
  hint="3 payments · vs last week"
  icon={Wallet}
  label="This week’s sales"
  tone="brand"
  value={formatKobo(rangeKobo)}
/>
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
5. Verify the layout at mobile (390px), tablet (768px), laptop (1280px), and
   desktop widths, plus 200% zoom and dark mode.
