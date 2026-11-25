# Gaps Design System & Foundation

This document defines the visual foundation for the Gaps student application across Class 6–8 maths and science. All styling, typography, component geometry, feedback states, and copy follow the specifications set here.

---

## 1. Tokens & Color Palette

The palette uses four core colours: **blue** (primary), **orange** (warmth, needs support, not-yet), **yellow** (honey for Sparks and rewards), and **bright parrot green** (success only: correct answers, Locked in, comebacks, circuit closed). **No purple or pink anywhere.**

All colors are exposed as CSS custom properties on `:root` and registered in Tailwind CSS v4 via `@theme inline`. Components must reference these design tokens (or corresponding Tailwind utility classes) and must never use raw hex values.

### Ink & Text

| Token            | Value     | Role / Usage                                                         |
| ---------------- | --------- | -------------------------------------------------------------------- |
| `--ink`          | `#1B2A4A` | Headings, strongest text, mascot outlines, Sparks star text          |
| `--text`         | `#33415C` | Body copy, general reading, labels                                   |
| `--muted`        | `#5F6B85` | Secondary text, captions, metadata (passes 4.5:1 contrast on ground) |
| `--muted-on-sky` | `#4A5A7A` | Subdued secondary text over sky hero surfaces                        |

### Surfaces & Grounds

| Token         | Value     | Role / Usage                                       |
| ------------- | --------- | -------------------------------------------------- |
| `--ground`    | `#F4F8FF` | Default page background                            |
| `--surface`   | `#FFFFFF` | Primary cards, modals, sheets                      |
| `--surface-2` | `#F9FBFF` | Inset areas, secondary wells, inactive containers  |
| `--line`      | `#DFE7F3` | Card borders, dividers, subtle separators          |
| `--grid`      | `#E6EEFB` | Notebook grid pattern lines on ground surfaces     |
| `--grid-card` | `#EDF3FC` | Notebook grid pattern lines on white card surfaces |

### Primary (Blue)

| Token             | Value     | Role / Usage                                                     |
| ----------------- | --------- | ---------------------------------------------------------------- |
| `--primary`       | `#2563EB` | Buttons, links, focus ring, active tab, "You can do this" status |
| `--primary-deep`  | `#1A47B8` | Button lip shadow, pressed state, text on soft blue              |
| `--primary-soft`  | `#EAF1FF` | Active tab background, quiet chips, soft highlights              |
| `--primary-tint`  | `#D6E4FF` | Focus halo, soft accent border                                   |
| `--primary-light` | `#93BBF5` | "Getting there" pie fill, second quantity in picture models      |
| `--primary-mid`   | `#5B8FE8` | "Getting there" pie stroke, decorative sprinkles                 |
| `--sky`           | `#E7F0FF` | Hero card surface background                                     |
| `--sky-lip`       | `#CFE0FF` | Hero card bottom depth lip shadow                                |

### Honey (Sparks, Quests, Rewards)

_Rule: Honey is reserved for Sparks, quests, and rewards. Never use it for error states._

| Token          | Value     | Role / Usage                                          |
| -------------- | --------- | ----------------------------------------------------- |
| `--honey`      | `#FFC44D` | Sparks star fill, quest accents, celebratory sparkles |
| `--honey-soft` | `#FFF1CC` | Honey card background, reward chip surface            |
| `--honey-ink`  | `#7A4E00` | High-contrast text on honey backgrounds               |
| `--honey-deep` | `#D9900B` | Sparks star stroke, deep gold accents                 |
| `--honey-lip`  | `#FFE0A0` | Honey card bottom depth lip shadow                    |

### Orange (Needs Support, Not-Yet Feedback)

| Token             | Value     | Role / Usage                                       |
| ----------------- | --------- | -------------------------------------------------- |
| `--orange`        | `#F2792B` | "Let's work on this" status pie, warm emphasis     |
| `--orange-soft`   | `#FFE9D6` | Gentle orange badge/well background                |
| `--orange-ink`    | `#A3470F` | High-contrast text on orange / feedback containers |
| `--feedback-bg`   | `#FFF3E6` | Background for not-yet feedback containers         |
| `--feedback-line` | `#FFD3AE` | Border for not-yet feedback containers             |

### Parrot Green (Success Only)

_Success states only: correct answers, "Got it", "Locked in", comebacks, "Beaten", circuit closed._

| Token          | Value     | Role / Usage                                                  |
| -------------- | --------- | ------------------------------------------------------------- |
| `--green`      | `#34C83E` | Icons, dots, solid "Locked in" fill (never used as body text) |
| `--green-soft` | `#E2F8DD` | Success badge and celebration banner backgrounds              |
| `--green-ink`  | `#1C6B25` | High-contrast text on `--green-soft` or white surfaces        |
| `--green-line` | `#9BE494` | Success container borders and circuit connectors              |

### Tangerine (Mascot Cheeks, Avatar Ring, Sprinkles Only)

| Token              | Value     | Role / Usage                            |
| ------------------ | --------- | --------------------------------------- |
| `--tangerine`      | `#FF9A4D` | Mascot cheeks, avatar border, sprinkles |
| `--tangerine-soft` | `#FFE6D2` | Avatar background fill                  |
| `--sprinkle-blue`  | `#5B8FE8` | Decorative blue sprinkle dots           |

### Greys

| Token        | Value     | Role / Usage                                        |
| ------------ | --------- | --------------------------------------------------- |
| `--grey-dot` | `#9AA5B8` | "Not explored yet" dashed ring, locked item icons   |
| `--empty`    | `#E8EEF7` | Empty fraction bar segments, idle calendar day dots |

### Keypad

| Token        | Value     | Role / Usage                                    |
| ------------ | --------- | ----------------------------------------------- |
| `--key`      | `#F1F5FC` | Math keypad key face                            |
| `--key-lip`  | `#D3DDEC` | Math keypad key bottom lip shadow               |
| `--key-tool` | `#E2ECFD` | Keypad utility/tool key face (backspace, clear) |

---

## 2. Typography

Gaps uses **Playfair Display** for display titles and **Noto Sans** for all body copy, controls, and numerals, loaded at build time via `next/font/google` with Devanagari fallback stacks:

1. **Playfair Display** (`--font-display`, weights `600`, `700`, `800`):
   - Used for the wordmark, screen titles, card titles, hero titles, celebration headings, and boss names.
   - **Headings only:** never use for numbers, buttons, or anything under `18px`.
   - Fallback stack includes `Noto Serif Devanagari` for Hindi headings.
2. **Noto Sans** (`--font-body`, weights `400`, `500`, `600`, `700`):
   - Used for body text, labels, inputs, buttons, chips, and **all numbers** (fractions, keypad keys, answer preview, Sparks star value, counts, initials, dates).
   - Fallback stack includes `Noto Sans Devanagari` for Hindi body copy.

> **Prompt Mapping Rule:** Wherever later specifications mention `"Baloo 2"`, apply **Playfair Display** (`--font-display`) for titles/headings and **Noto Sans 700** (`--font-body font-bold`) for buttons, numbers, fractions, keypad keys, or initials. Wherever `"Mukta"` is named, apply **Noto Sans** (`--font-body`).

### Global Body Configuration

- **Base font size**: `17px` on mobile (`<640px`) / `16px` on desktop (`>=640px`).
- **Line height**: `1.45`.
- **Text color**: `var(--text)` (`#33415C`).
- **Page background**: `var(--ground)` (`#F4F8FF`).
- **Tabular numerals**: `font-variant-numeric: tabular-nums` (`tabular-nums`) on numbers, scores, counters, fractions, and dates.

### Type Scale

| Level                | Font             | Size (Mobile / Desktop)   | Line Height | Weight                          |
| -------------------- | ---------------- | ------------------------- | ----------- | ------------------------------- |
| **Hero Title**       | Playfair Display | 28px / 44px               | 1.05        | 700–800                         |
| **Screen Title**     | Playfair Display | 28px / 36px               | 1.1         | 700                             |
| **Section Title**    | Playfair Display | 20–22px / 28px            | 1.2         | 700                             |
| **Buttons**          | Noto Sans        | 17–20px                   | 1.0         | 700                             |
| **Body**             | Noto Sans        | 17px / 16px               | 1.45        | 400 (regular) or 600 (semibold) |
| **Small / Captions** | Noto Sans        | 14–15px                   | 1.4         | 500 or 600                      |
| **Minimum**          | Noto Sans        | 13px (strict lower bound) | 1.3         | 600                             |

---

## 3. Shape, Depth, Spacing & Grid

### Tight Corner Radius Scale

Corners stay tight so surfaces feel hand-crafted, not bubbly. **Never make a button or card a full pill.** Only true circles stay round (`rounded-full`): avatars, status pies, day dots, and progress dots.

| Token         | Value (Mobile / Desktop) | Role / Usage                                                  |
| ------------- | ------------------------ | ------------------------------------------------------------- |
| `--radius-lg` | `14px` / `16px` desktop  | Cards, hero panels, sheet top corners                         |
| `--radius-md` | `10px`                   | Buttons, inputs, navigation items, icon buttons, inset panels |
| `--radius-sm` | `8px` / `10px` desktop   | Keypad keys, quest slot pills                                 |
| `--radius-xs` | `6px`                    | Status chips, small badges, fraction bar ends                 |

### Depth & Elevation

- **Primary Button**:
  - Background: `var(--primary)` (`#2563EB`), white `Noto Sans 700` text.
  - Height: `54px–58px` (compact variant `md`: `48px`, `lg`: `56px`).
  - Radius: `var(--radius-md)` (`10px`).
  - Depth: `box-shadow: 0 4px 0 var(--primary-deep), 0 10px 20px rgba(37,99,235,0.25)`.
  - Pressed (`:active`): `transform: translateY(2px)`, lip shrinks to `0 2px 0 var(--primary-deep)`.
- **Hero Card Lip**:
  - Background: `var(--sky)` (`#E7F0FF`) with subtle `.paper` notebook grid.
  - Depth: `box-shadow: 0 6px 0 var(--sky-lip)` (`8px` on desktop).
- **Honey Card Lip**:
  - Background: `var(--honey-soft)` (`#FFF1CC`).
  - Depth: `box-shadow: 0 6px 0 var(--honey-lip)`.
- **White Cards**:
  - Background: `var(--surface)` (`#FFFFFF`).
  - Border: `1px solid var(--line)`.
  - No blurry grey drop shadows.

### Spacing & Layout

- **Scale**: Multiples of `4px` (`4`, `8`, `12`, `16`, `20`, `24`, `32`, `40`, `48px`).
- **Screen Padding**: `16px` on mobile / `24px` on desktop.
- **Max Content Width**: `1200px` centered (`max-w-[1200px] mx-auto`).

### Notebook Grid (`.paper`)

- Ruled 1px horizontal notebook grid providing warmth and graph-paper structure:
  - On `--ground`: 1px lines using `var(--grid)` every `22px`.
  - On `--surface`: 1px lines using `var(--grid-card)` every `20px`.
  - On `--sky` hero cards: subtle lines every `22px` using `rgba(37, 99, 235, 0.07)`.

---

## 4. Status System

Replaces all legacy GapMap indicators. Every status is rendered as a small fraction-pie SVG (`18–24px`) and **always appears alongside its text label**, never indicated by colour alone.

| Engine Status   | Student Label          | Icon Specification                                                                  |
| --------------- | ---------------------- | ----------------------------------------------------------------------------------- |
| `not_assessed`  | **Not explored yet**   | Empty circle, `1.6px` dashed stroke in `var(--grey-dot)` (`#9AA5B8`)                |
| `needs_support` | **Let's work on this** | White circle, `var(--orange)` stroke, top-right quarter filled `var(--orange)`      |
| `developing`    | **Getting there**      | White circle, `var(--primary-mid)` stroke, right half filled `var(--primary-light)` |
| `demonstrated`  | **You can do this**    | Solid `var(--primary)` (`#2563EB`) circle                                           |
| `retained`      | **Locked in**          | Solid `var(--green)` (`#34C83E`) circle with a crisp white 5-point star             |

---

## 5. Copy & Tone Rules

1. **Sentence Case Everywhere**:
   - Sentence case for headings, labels, eyebrows, and buttons. No ALL-CAPS labels or eyebrows.
2. **No Arrows in Button Text**:
   - Never use directional arrows (`→` or `←`) in button labels.
3. **No Emoji in the UI**:
   - Use crisp SVGs or clean text; never system emoji.
4. **Descriptive Action Buttons**:
   - `"Continue learning"`, `"Start quest"`, `"Check"`, `"Try again"`, `"Practice this"`.
5. **Gentle, Constructive Feedback**:
   - Copy says **"not yet"**, never `"wrong"`, `"failed"`, or `"incorrect"`. No timers, ranks, or streak-loss copy.
6. **Shield Engine Internals**:
   - Never show reason codes, policy versions, `"kind"`, `"reliability"`, `"evidence"`, `"belief"` to students.

---

## 6. Copy Glossary

| Old Prototype Copy                                  | New Standardized Copy                                                 |
| --------------------------------------------------- | --------------------------------------------------------------------- |
| Remembered                                          | **Locked in**                                                         |
| Demonstrated                                        | **You can do this**                                                   |
| Developing                                          | **Getting there**                                                     |
| Needs Support                                       | **Let's work on this**                                                |
| Not Explored                                        | **Not explored yet**                                                  |
| Target skill / Active session / Session in progress | **Pick up where you left off**                                        |
| Need a hint?                                        | **Hint**                                                              |
| Worked example                                      | **Show me an example** (_"Example"_ where space is tight)             |
| Explain with pictures                               | **Another way**                                                       |
| Check Answer                                        | **Check**                                                             |
| Measurement reliability: Missing                    | **We need a few more answers to be sure.**                            |
| reliability stale                                   | **It's been a while. A quick check will refresh this.**               |
| reliability conflicting                             | **Your answers have been up and down. A couple more will settle it.** |
