---
name: hairline
description: "Use when adding, styling, or customizing interactive isometric SVG illustrations using `@lucasmarkes/hairline` or `@/components/ui/hairline` (pointer-reactive technical figures with shadcn theme tokens)."
metadata:
  category: frontend-ui
  triggers: hairline, isometric, illustration, interactive figure, lucasmarkes
---

# Hairline Isometric Figures

Use **`@/components/ui/hairline`** (located at `src/components/ui/hairline.tsx`) or **`@lucasmarkes/hairline/react`** (`v0.5.1`) whenever a UI needs subtle, interactive, pointer-responsive isometric line illustrations that automatically follow light/dark theme tokens.

## Installed Components (`src/components/ui/hairline.tsx`)
Pre-wrapped **25** figures mapped to shadcn CSS variables (`--background`, `--foreground`, `--muted-foreground`, `--border`):
- **Workspace / Hardware:** `Keyboard`, `Laptop`, `Terminal`, `Phone`, `Exploded`
- **Infra / Security / Network:** `Cabinet`, `Vault`, `Lockers`, `Padlock`, `Patch`, `Dish`, `Router`, `Hub`, `Relay`, `Settle`
- **Code / Workflow / Data Motion:** `Branches`, `Format`, `Rebuild`, `Stack`, `Riffle`, `Terrain`, `Phosphor`, `Slow`, `Turntable`, `Elevator`

Additional **8** figures exported by `@lucasmarkes/hairline/react` (`33` total):
- `Loupe`, `Sieve`, `Rail`, `Plug`, `Query`, `Drawer`, `Basket`, `Plot` — import from `@lucasmarkes/hairline/react` (or add matching wrappers in `src/components/ui/hairline.tsx` with the same `tokens` `style` map).

## Props & Options
Every figure renders at its parent width with a `5:4` aspect ratio, forwards its `ref` to a `<div>`, and accepts all standard `<div>` attributes (except `children`) plus:
- `intensity?: number` — pointer response strength (`0` to `1`, default `0.5`)
- `theme?: "auto" | "light" | "dark"` — defaults to `"auto"` (follows `.dark`, `[data-theme="dark"]`, or `color-scheme`)
- `label?: string` — accessible name (or `aria-label`)
- `onRead?: (text: string) => void` — callback when figure readout changes
- `play?: boolean` — autonomous demo loop until pointer/focus arrives (default `false`; respects `prefers-reduced-motion`)

## Theme Tokens
Override on the component or any ancestor via CSS / `style`:
- `--hairline-plate`: fill behind overlapping plates (must match container surface background, never transparent)
- `--hairline-hi`, `--hairline-edge`, `--hairline-mid`, `--hairline-lo`: stroke hierarchy colors
- `--hairline-stroke`: stroke width in CSS px (e.g. `0.9`)

## Companion Skills
For creating brand-new custom Hairline figures or converting existing SVGs into Hairline's isometric engine, also use **`hairline-create`** and **`hairline-adopt`** (from `lucasmarkes/hairline`).
