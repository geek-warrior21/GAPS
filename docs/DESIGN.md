# Gaps Design System & Foundation

This document defines the visual foundation for the Gaps student application across Class 6–8 maths and science. All styling, typography, component geometry, feedback states, and copy follow the specifications set here.

---

## 1. Tokens & Color Palette

All colors are exposed as CSS custom properties on `:root` and registered in Tailwind CSS (via `@theme inline` in Tailwind v4). Components must reference these design tokens (or corresponding Tailwind utility classes) and must never use raw hex values.

### Ink & Text

| Token                 | Value     | Role / Usage                                                            |
| --------------------- | --------- | ----------------------------------------------------------------------- |
| `--ink`               | `#2E2457` | Headings, strongest text, primary emphasis                              |
| `--text`              | `#3F3866` | Body text, labels, general reading                                      |
| `--muted`             | `#6E6790` | Secondary text, captions, metadata; passes 4.5:1 contrast on `--ground` |
| `--muted-on-lavender` | `#5A5285` | Subdued secondary text placed over lavender surfaces                    |

### Surfaces & Grounds

| Token         | Value     | Role / Usage                                       |
| ------------- | --------- | -------------------------------------------------- |
| `--ground`    | `#F8F5FF` | Default page background                            |
| `--surface`   | `#FFFFFF` | Primary cards, modals, sheets                      |
| `--surface-2` | `#FBF9FF` | Inset areas, secondary wells, inactive containers  |
| `--line`      | `#E8E1F7` | Card borders, dividers, subtle separators          |
| `--grid`      | `#EEE8FB` | Notebook grid pattern lines on ground surfaces     |
| `--grid-card` | `#F2EDFC` | Notebook grid pattern lines on white card surfaces |

### Primary (Violet)

| Token            | Value     | Role / Usage                                                  |
| ---------------- | --------- | ------------------------------------------------------------- |
| `--primary`      | `#5B4BD8` | Primary action buttons, links, active tabs, focus ring        |
| `--primary-deep` | `#4537B8` | Primary button lip shadow, pressed state, text on soft violet |
| `--primary-soft` | `#EFEBFF` | Active tab background, subtle chips, highlights               |
| `--primary-tint` | `#E2DCFF` | Focus halo, soft outline accents                              |
| `--lavender`     | `#EDE8FF` | Hero card background, special callout containers              |
| `--lavender-lip` | `#DDD4FF` | Hero card bottom depth lip shadow                             |

### Honey (Sparks, Quests, Rewards)

_Rule: Honey is reserved for sparks, quests, and rewards. It is never used for error states._

| Token          | Value     | Role / Usage                                          |
| -------------- | --------- | ----------------------------------------------------- |
| `--honey`      | `#FFC44D` | Sparks counter, quest accents, celebratory highlights |
| `--honey-soft` | `#FFF1CC` | Honey card background, reward chip surface            |
| `--honey-ink`  | `#7A4E00` | High-contrast text on honey backgrounds               |
| `--honey-deep` | `#D9900B` | Honey button lip shadow, deep coin accents            |
| `--honey-lip`  | `#FFE0A0` | Honey card bottom depth lip shadow                    |

### Peach (Needs Support & Not-Yet Feedback)

| Token             | Value     | Role / Usage                                          |
| ----------------- | --------- | ----------------------------------------------------- |
| `--peach`         | `#F07F5A` | Needs-support status icon, formative feedback accents |
| `--peach-soft`    | `#FFE7DE` | Feedback card accents, gentle tint                    |
| `--peach-ink`     | `#A2401C` | High-contrast feedback heading and callout text       |
| `--feedback-bg`   | `#FFF2E8` | Background for not-yet explanation boxes              |
| `--feedback-line` | `#FFD2BC` | Border for not-yet explanation boxes                  |

### Mint (Locked In, Comebacks, Success)

| Token         | Value     | Role / Usage                                            |
| ------------- | --------- | ------------------------------------------------------- |
| `--mint`      | `#1E9C86` | Locked-in status, comeback badges, success confirmation |
| `--mint-soft` | `#DCF5EE` | Success card background, verified pill background       |
| `--mint-ink`  | `#0F6B5B` | High-contrast text on mint surfaces                     |
| `--mint-line` | `#A8E3D6` | Border for success containers                           |

### Rose (Cheeks, Avatars, Accents)

| Token             | Value     | Role / Usage                                      |
| ----------------- | --------- | ------------------------------------------------- |
| `--rose`          | `#FF8FB1` | Mascot cheeks, avatar rings, decorative sprinkles |
| `--rose-soft`     | `#FFE0EA` | Soft avatar background                            |
| `--sprinkle-mint` | `#7FD8C3` | Decorative confetti and sprinkles only            |

### Keypad

| Token        | Value     | Role / Usage                                    |
| ------------ | --------- | ----------------------------------------------- |
| `--key`      | `#F6F2FF` | Math keypad key face                            |
| `--key-lip`  | `#E0D8F5` | Math keypad key bottom lip shadow               |
| `--key-tool` | `#ECE6FF` | Keypad utility/tool key face (backspace, clear) |

---

## 2. Typography

Gaps uses two complementary font families loaded via `next/font/google` (self-hosted at build time), with full Devanagari support for English and Hindi interfaces:

1. **Baloo 2** (`--font-display`): Weights `500`, `600`, `700`, `800`.
   - Used for screen titles, hero titles, section headings, buttons, numbers, fractions, and keypad keys.
2. **Mukta** (`--font-body`): Weights `400`, `500`, `600`, `700`.
   - Used for body text, explanatory paragraphs, labels, inputs, and feedback messages.

### Global Body Configuration

- **Base font size**: `17px` on mobile (<640px) / `16px` on desktop (≥640px).
- **Line height**: `1.45`.
- **Text color**: `var(--text)` (`#3F3866`).
- **Page background**: `var(--ground)` (`#F8F5FF`).
- **Tabular numerals**: Numbers, scores, counters, fraction numerators and denominators must use `font-variant-numeric: tabular-nums` (`tabular-nums` in Tailwind).

### Type Scale

| Level                | Font    | Size (Mobile / Desktop)   | Line Height | Weight                          |
| -------------------- | ------- | ------------------------- | ----------- | ------------------------------- |
| **Hero Title**       | Baloo 2 | 28px / 44px               | 1.05        | 700–800                         |
| **Screen Title**     | Baloo 2 | 28px / 36px               | 1.1         | 700                             |
| **Section Title**    | Baloo 2 | 20–22px / 28px            | 1.2         | 700                             |
| **Buttons**          | Baloo 2 | 17–20px                   | 1.0         | 700                             |
| **Body**             | Mukta   | 17px / 16px               | 1.45        | 400 (regular) or 600 (semibold) |
| **Small / Captions** | Mukta   | 14–15px                   | 1.4         | 500 or 600                      |
| **Minimum**          | Mukta   | 13px (strict lower bound) | 1.3         | 600                             |

---

## 3. Shape, Depth, Spacing & Grid

### Corner Radius

- **Cards & Primary Panels**: `28px` on mobile / `32px` on desktop.
- **Bottom Sheets**: `28px` on top corners (`rounded-t-[28px]`).
- **Keypad Keys**: `14px` on mobile / `18px` on desktop.
- **Buttons & Chips**: Fully rounded pill (`rounded-full`).

### Depth & Elevation

- **Primary Button**:
  - Background: `var(--primary)` (`#5B4BD8`), text white.
  - Height: `54px–58px`.
  - Shape: Pill (`rounded-full`).
  - Depth: `box-shadow: 0 4px 0 var(--primary-deep), 0 10px 20px rgba(91,75,216,0.25)`.
  - Pressed (`:active`): `transform: translateY(2px)`, lip shrinks to `0 2px 0 var(--primary-deep)`.
- **Hero Card Lip**:
  - Background: `var(--lavender)`.
  - Depth: `box-shadow: 0 6px 0 var(--lavender-lip)` (mobile) / `0 8px 0 var(--lavender-lip)` (desktop).
- **Honey Card Lip**:
  - Background: `var(--honey-soft)`.
  - Depth: `box-shadow: 0 6px 0 var(--honey-lip)`.
- **White Cards**:
  - Background: `var(--surface)`.
  - Border: `1px solid var(--line)`.
  - No blurry or muddy grey drop shadows.

### Spacing & Layout

- **Scale**: Multiples of `4px` (`4`, `8`, `12`, `16`, `20`, `24`, `32`, `40`, `48px`).
- **Screen Padding**: `16px` on mobile / `24px` on desktop.
- **Max Content Width**: `1200px` centered (`max-w-6xl mx-auto`).

### Notebook Grid (`.paper`)

- A subtle ruled notebook background pattern providing warmth and structure.
- Utility class `.paper`:
  - On `--ground`: 1px line using `var(--grid)` every `22px`.
  - On white `--surface`: 1px line using `var(--grid-card)` every `20px`.

---

## 4. Status System

The status system replaces all legacy GapMap indicators. Each status is rendered as a clean fraction-pie SVG icon (18–24px) and **always appears alongside its student-facing text label**, never indicated by colour alone.

| Engine Status   | Student Label          | Icon Specification                                                              |
| --------------- | ---------------------- | ------------------------------------------------------------------------------- |
| `not_assessed`  | **Not explored yet**   | Empty circle, `1.6px` dashed stroke in `#A29CBD` (`--status-not-assessed`)      |
| `needs_support` | **Let's work on this** | White circle, `--peach` stroke (`#F07F5A`), top-right quarter filled `--peach`  |
| `developing`    | **Getting there**      | White circle, `#8E82EE` stroke, right half filled with `#B7AEF6`                |
| `demonstrated`  | **You can do this**    | Solid `--primary` (`#5B4BD8`) circle                                            |
| `retained`      | **Locked in**          | Solid `--mint` (`#1E9C86`) circle with a crisp white 5-point star in the center |

---

## 5. Copy & Tone Rules

1. **Sentence Case Everywhere**:
   - Use sentence case for headings, section titles, card labels, and buttons.
   - Do not use ALL-CAPS labels, tags, or eyebrows.
2. **No Directional Arrows in Button Labels**:
   - Buttons must not contain arrows like `→` or `←`.
3. **No Emoji in the Student UI**:
   - Icons must be clean SVGs or text glyphs; never use system emoji.
4. **Descriptive Action Buttons**:
   - Buttons state explicitly what action occurs when tapped:
     - `"Continue learning"` (not "Next" or "Go")
     - `"Start quest"`
     - `"Check"` (not "Check Answer")
     - `"Try again"`
     - `"Practice this"`
5. **Gentle, Constructive Student Feedback**:
   - Student copy says **"not yet"**, never "wrong", "failed", or "incorrect".
   - No timers, countdowns, ranks, leaderboards, or streak-loss warnings.
6. **Shield Engine Internals**:
   - Never surface internal engine concepts to students: reason codes, policy versions, `kind`, `reliability`, `evidence`, `belief`, `theta`, `variance`.

---

## 6. Copy Glossary

All legacy prototype copy must be mapped to the standardized student-facing copy according to this table:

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
