# AllowanceAI — Design.md

## 1. Design philosophy

**Direction (v2, superseding the Flux-inspired light theme):**
**Neo-brutalism, Notion-structured.**

Two halves, and they do different jobs:

- **Notion supplies the information architecture.** Modular blocks stacked down a
  single readable column, inline data tables instead of decorative charts, explicit
  section dividers, generous whitespace *between* blocks, and collapsible groups so a
  data-heavy screen can be skimmed before it is read.
- **Neo-brutalism supplies the rendering.** Thick visible borders, hard offset
  shadows with no blur, flat saturated color blocks, oversized typography. Nothing
  floats, nothing glows, nothing is borderless.

Why this suits *this* product specifically: the app's core claim is that its numbers
are interrogable — every figure has a "why am I seeing this?" disclosure, every
assistant answer shows its sources. Soft minimalism asks to be trusted. A brutalist
surface shows its construction: hard edges, visible structure, a number you can see
the box around. The aesthetic and the product thesis point the same way.

**Non-negotiable:** brutalist, not chaotic. Grid-breaking touches earn their place by
drawing the eye to the right block; readability wins every tie.

### The focal-block rule

The old direction allowed **one dark card per screen**. The equivalent here:
**one accent-filled focal block per screen.** Every other block is off-white with a
black border and hard shadow; exactly one block is filled with a saturated accent.
That block is the screen's answer to "what am I here to find out?" — not necessarily
its largest element.

### What was borrowed, and from where

Named so a future reader can check the source rather than take the word for it.

| Source | What was taken |
|---|---|
| **Notion** | The block model itself: every section is a self-contained unit with its own heading, separated by whitespace rather than nested in panels. Also the inline database view — a table that lives *in* the page rather than in a modal — and the toggle/collapse affordance for secondary detail. |
| **Gumroad (2021 redesign)** | The proof that this style survives commercial, money-handling UI. Specifically: flat black 1–4px borders on every interactive element, large flat color fields behind product/stat content, and a deliberately plain grotesque for body copy so the bold display type carries all the personality. |
| **Neobrutalism.dev** (shadcn/Tailwind component set) | The token-level mechanics — treating border width and shadow offset as named design tokens rather than per-component CSS, and the press interaction where the shadow collapses as the element translates by the same offset. The implementation detail in §4 follows this. |
| **Figma Community neo-brutalism kits** | The convention of a single hard shadow direction (down-right) applied globally, and sticker-style tags/pills with full borders instead of tinted-background chips. |
| **Memphis design / Swiss poster typography** (the style's ancestry) | Permission for asymmetry and for type as a graphic element rather than a label — the oversized stat numerals in §4 come from here, not from dashboard convention. |

**What was deliberately *not* taken:** the web-brutalism habit of raw unstyled HTML,
default blue links, clashing colors, and marquee/novelty motion. This is
*neo*-brutalism — a designed style that references rawness. A finance app that looks
broken reads as untrustworthy.

## 2. Core screens (with creative direction per screen)

| Screen | Purpose | Creative notes |
|---|---|---|
| **Login / Signup** | Auth entry | Full-bleed `--acc-yellow` background, with a single off-white bordered block floated slightly left of center and rotated **-1.5°** — the one place the rotation trick is used, because there is no data to misalign. Wordmark set oversized in the display font above the block, partly overlapping its top border. Google OAuth and the email form are the same tactile button treatment, stacked, full width, no "or" divider ornament — just a labelled section break. Rotation is dropped under `prefers-reduced-motion` and below 480px. |
| **Dashboard** | Daily overview | Notion-style single column of blocks, not a card grid. Block 1: **Safe-to-Spend Today** — the accent-filled focal block, `--acc-yellow`, with the rupee figure set in the display font at ~`--text-hero` (72px desktop), the division that produced it (`₹4,651 ÷ 17 days`) in body type directly beneath it, and a collapsible "how is this calculated?" toggle. Block 2: **Safety Score** as a horizontal segmented bar — ten hard-bordered cells filling left to right, not a donut; a discrete count is more honest than a smooth arc for a score built from thresholds. Block 3: **This month** as an inline table (category / budgeted / spent / left), each row 2px-bordered, over-budget rows filled `--acc-coral`. Block 4: **Recent transactions**, five rows, "see all" as a bordered text button. Kebab menus are gone — Notion's hover-revealed `⋯` on the block's left gutter instead. |
| **Chat (RAG assistant)** | Ask questions about spending | Asymmetry does real work here: user messages are bordered off-white blocks aligned right with a shadow offset **down-left**; assistant messages align left with the standard down-right shadow. The shadow direction alone tells you who spoke. Citations are sticker-pills below the answer — full black border, `--acc-teal` fill for keyword+semantic, off-white for semantic-only — each expanding into an inline bordered row with the transaction's date, merchant and amount. The ungrounded-answer warning is a `--acc-coral` filled block **above** the answer, same width, impossible to scroll past. |
| **Transactions** | Full list, filter/search | The purest Notion-inline-table screen: one bordered table, 2px internal rules, 3px outer border, sticky bordered header. Category is a sticker-pill, source (SMS / bank / manual) is a monospace uppercase tag rather than an icon — legible without a legend. Filters are a row of toggle buttons that show their pressed state (shadow collapses, stays collapsed while active), not a dropdown. Flagged duplicates get a `--acc-coral` left edge at `--border-width-thick` and the literal label `DUPLICATE — NOT COUNTED`. |
| **Budgets & Goals** | Track progress | Progress is a **hard-bordered segmented bar**, not a ring: an outer 3px black container, filled left-to-right in `--acc-teal`, overflow past 100% continuing in `--acc-coral` so going over budget is visibly a different substance, not a redder version of the same. Each budget is its own block with the amount oversized. The goal closest to completion is the accent-filled focal block. |
| **Spending Calendar** | Heatmap | A hard grid of square bordered cells — no gaps, shared borders, so it reads as one object. Intensity is **four discrete steps** of `--acc-yellow` (off-white → 25% → 60% → 100%), never a continuous ramp: discrete steps are readable without a gradient legend and survive a colorblind viewer better. Today's cell gets `--border-width-thick`. Hovering shows a bordered tooltip block with the day's figure, placed with hard offset, never a soft popover. |
| **Financial Wrapped** | Monthly story cards | Where the one-focal-block rule is suspended on purpose: the whole sequence is full-bleed accent panels, one stat per screen, cycling `--acc-yellow` → `--acc-teal` → `--acc-coral` → ink-black, each with the stat set as large as the viewport allows in the display font and a one-line caption. The only black-background screens in the app. Advance is a tactile full-width bordered button, not a swipe-only gesture. |
| **Settings** | Linked accounts, prefs | Deliberately the flattest screen: no accent fill at all, no focal block, `--shadow-offset-sm` throughout, borders at `--border-width-thin`. Administrative calm by contrast. The exception is destructive actions (unlink account, delete data), which are `--acc-coral` filled with a full black border — the one place a bold block means *stop*, and it should be the only bold thing on the screen. |

## 3. Design tokens

Concrete values, not directions. Border widths and shadow offsets are **tokens**, not
per-component decisions — a style built on repeated hard edges falls apart the moment
two components disagree about what "thick" means.

```css
:root {
  /* ── Base ─────────────────────────────────────────────────────────── */
  --ink:            #0D0D0D;   /* near-black. Every border, all body text.     */
  --ink-soft:       #3D3D3D;   /* secondary text only — never a border.        */
  --paper:          #F4F1E8;   /* warm off-white page canvas                   */
  --paper-raised:   #FFFDF7;   /* block fill — a shade lighter than the canvas,
                                  so a block reads as above the page even
                                  before its shadow is drawn                   */

  /* ── Accents (3, and each one carries meaning) ─────────────────────── */
  --acc-yellow:     #FFD23F;   /* focal blocks, primary CTA, heatmap intensity */
  --acc-teal:       #2EC4B6;   /* positive / safe / on-track / confirmed        */
  --acc-coral:      #FF5C5C;   /* over budget / danger / duplicate / destructive */

  /* Finance app: accents are semantic, not decorative. Yellow = "look here",
     teal = "you are fine", coral = "you are not". Never use coral as a
     neutral fourth series — it means something, and a chart that uses it
     decoratively teaches users to ignore it where it matters.             */

  /* ── Borders ──────────────────────────────────────────────────────── */
  --border-width-thin:   2px;  /* table rules, inline tags, Settings blocks    */
  --border-width:        3px;  /* default: every block, button, input          */
  --border-width-thick:  4px;  /* focal block, primary CTA, today, flagged edge */
  --border-color:        var(--ink);   /* never anything else                  */

  /* ── Hard shadows (no blur, ever — the 4th value stays 0) ─────────── */
  --shadow-offset-sm:  3px;
  --shadow-offset:     5px;
  --shadow-offset-lg:  8px;    /* focal block only                            */

  --shadow-hard:    var(--shadow-offset)    var(--shadow-offset)    0 0 var(--ink);
  --shadow-hard-sm: var(--shadow-offset-sm) var(--shadow-offset-sm) 0 0 var(--ink);
  --shadow-hard-lg: var(--shadow-offset-lg) var(--shadow-offset-lg) 0 0 var(--ink);
  --shadow-hard-left: calc(-1 * var(--shadow-offset)) var(--shadow-offset) 0 0 var(--ink);

  /* ── Radius: nearly square, not fully ─────────────────────────────── */
  --radius-block:  6px;        /* 0 reads as unfinished; 6px reads as decided  */
  --radius-pill:   999px;      /* sticker-tags only                           */

  /* ── Type ─────────────────────────────────────────────────────────── */
  --font-display: 'Archivo Black', 'Space Grotesk', sans-serif;
  --font-body:    'DM Sans', 'Inter', sans-serif;
  --font-mono:    'JetBrains Mono', ui-monospace, monospace;

  --text-hero:  4.5rem;   /* 72px — the single focal number per screen         */
  --text-stat:  2.5rem;   /* 40px — block-level stat numbers                   */
  --text-h2:    1.5rem;   /* 24px — block headings, display font, uppercase    */
  --text-body:  1rem;
  --text-small: 0.8125rem;

  /* ── Spacing: whitespace BETWEEN blocks is the Notion half ────────── */
  --block-gap:     2rem;   /* vertical rhythm between blocks                   */
  --block-padding: 1.5rem;
}
```

### Font choices

Both are free on Google Fonts, both have the weight range this needs.

- **Display: `Archivo Black`** — a single-weight grotesque with almost no internal
  counter space at large sizes. It is the better fit precisely because it is
  *inflexible*: it only works big and bold, which is exactly how display type should
  be used here, and it cannot be accidentally misused as body copy.
- **Alternative display: `Bricolage Grotesque`** — variable, with optical sizing and
  slightly irregular letterforms. Pick this instead if the final read feels too
  corporate; it has more of the style's hand-made edge, at the cost of being easier
  to use badly.
- **Body: `DM Sans`** — deliberately neutral and quiet. Gumroad's lesson: if the body
  font also has personality, the two fight and the display type stops landing.
- **Mono: `JetBrains Mono`** — for source tags, reference numbers and UPI handles.
  These are exact-match strings; a proportional font makes them harder to verify
  against a bank statement.

> **One decision left open on purpose:** `--paper` at `#F4F1E8` is warm. A cooler
> `#F0F0F0` or pure `#FFFFFF` canvas is a legitimate alternative and would make the
> yellow focal blocks louder. Worth deciding against a real built screen rather than
> here.

## 4. Component conventions

**Every block** — card, panel, table, message, tooltip, menu:

```css
.block {
  background: var(--paper-raised);
  border: var(--border-width) solid var(--border-color);
  border-radius: var(--radius-block);
  box-shadow: var(--shadow-hard);
  padding: var(--block-padding);
}
```

- **Shadow direction is global:** down-right, always, so the implied light source is
  consistent and the page reads as one physical stack. The *only* exception is the
  chat screen's right-aligned user messages (`--shadow-hard-left`), where the flip is
  carrying information rather than decorating.
- **Tactile press state.** The element translates by exactly the shadow offset and
  the shadow collapses to zero — so it travels to where its own shadow was. Any other
  pairing of numbers breaks the physical illusion:

  ```css
  .btn:active {
    transform: translate(var(--shadow-offset), var(--shadow-offset));
    box-shadow: 0 0 0 0 var(--ink);
  }
  ```
- **Hover lifts, it does not glow:** shadow grows from `--shadow-offset` to
  `--shadow-offset-lg` and the element translates up-left by the difference.
- **Focus is a visible offset ring**, never a browser outline and never removed:
  `outline: var(--border-width) solid var(--acc-teal); outline-offset: 3px;`
- **Text on accent fills is always `--ink`.** All three accents are light enough that
  white text fails contrast on them; black passes on all three. Making this a rule
  rather than a per-case judgement removes a whole class of accessibility bug.
- **Stat numbers** use `--font-display`, uppercase/tabular, with the label *below* in
  `--text-small` body font — label under number, not above. Trend indicators are
  bordered sticker-pills with a literal `+5%` / `-12%`, never a bare colored arrow.
- **Tables are first-class, charts are not.** The default presentation for "a set of
  numbers" is a bordered inline table. A chart has to earn its place by showing
  something a table cannot (shape over time, intensity over a calendar). This is the
  Notion half of the direction doing real work, and it is a reversal of the old
  donut-chart-first rule.
- **Progress is segmented, never a smooth ring or gradient bar.** Discrete filled
  cells inside a hard container. Overflow past 100% switches to `--acc-coral` rather
  than continuing in teal.
- **No kebab menus.** A hover-revealed `⋯` in the block's left gutter, Notion-style,
  opening a bordered menu block with hard shadow.
- **Sticker-pills** (categories, sources, citations) carry a full
  `--border-width-thin` border and `--radius-pill` — a bordered sticker, not a tinted
  chip. Tinted chips are the soft-minimal pattern this direction replaces.
- **Navigation:** no dark sidebar. A full-width top bar with a bottom border at
  `--border-width-thick`, the wordmark in display type, and nav items as bordered
  buttons where the active one is `--acc-yellow` filled with its shadow permanently
  collapsed — the active tab looks *pressed in*.

## 5. Mobile vs web differences

- **Mobile:** bottom tab bar with a top border at `--border-width-thick`, tabs as
  bordered buttons, active tab `--acc-yellow` filled and pressed. Blocks go full
  width minus a 16px gutter. `--shadow-offset` drops to 3px and
  `--shadow-offset-lg` to 5px — a 5–8px shadow on a 360px screen eats real layout
  room. `--text-hero` drops to 3rem.
- **Web:** top bar as in §4; the block column is capped at **720px** and centered.
  Resist widening it into a multi-column dashboard — a single readable column *is*
  the Notion half, and it is also why this direction will survive on a phone without
  a separate layout.
- **Both:** same tokens, same one-focal-block rule, same tables-before-charts rule,
  same global shadow direction.
- **Rotation touches are web-only** (auth screen), and dropped under 480px.

## 6. Accessibility baseline

Neo-brutalism is unusually *helpful* here — thick borders and high-contrast fills are
what accessibility guidance asks for anyway. Two places it can still go wrong:

- **Contrast — computed, not estimated.** WCAG 2.1 relative-luminance ratios for this
  exact palette:

  | Background | with `--ink` `#0D0D0D` | with white |
  |---|---|---|
  | `--paper` `#F4F1E8` | **17.2:1** ✅ | 1.06:1 ❌ |
  | `--acc-yellow` `#FFD23F` | **13.5:1** ✅ | 1.44:1 ❌ |
  | `--acc-teal` `#2EC4B6` | **10.0:1** ✅ | 1.95:1 ❌ |
  | `--acc-coral` `#FF5C5C` | **6.4:1** ✅ | 3.03:1 ❌ |

  Every accent passes comfortably with ink and **fails with white** — including coral,
  which looks dark enough for white text and is not. That asymmetry is the whole
  reason §4 states "text on accent fills is always `--ink`" as a rule rather than a
  judgement call. If a fourth accent is ever added, it must clear 4.5:1 against ink
  before it enters the token file.
- `--ink-soft` `#3D3D3D` is for secondary text **on `--paper` only** (9.6:1). On coral
  it drops to 3.6:1 and fails; accent-filled blocks use full `--ink` throughout.
- **Color is never the only signal.** Over-budget rows are coral *and* carry a
  literal label. Flagged duplicates are coral *and* say `DUPLICATE — NOT COUNTED`.
  Calendar intensity uses four discrete steps rather than a ramp, so the steps are
  distinguishable as steps.

### The calendar heatmap scale — and the one place ink loses

Built 2026-12-06. The heatmap is a **sequential** encoding (one hue, light to dark,
by magnitude), not a categorical one, plus coral held back as a **reserved status**
for "more than double your daily pace" — never as a fourth magnitude step.

| Step | Fill | Means | Text | Ratio |
|---|---|---|---|---|
| `--heat-none` | `#F4F1E8` (paper) | nothing spent | ink | 17.2:1 ✅ |
| `--heat-within` | `#FFD95A` | at or under the daily pace | ink | 14.2:1 ✅ |
| `--heat-over` | `#8F6400` | over the daily pace | **paper** | 4.66:1 ✅ |
| `--heat-far` | `#FF5C5C` (coral) | more than double the pace | ink | 6.4:1 ✅ |

Two things here were decided by measurement, not taste:

- **Why three spend steps and not five.** A yellow hue runs out of room. `#FFD95A`
  against `#E0A800` measures **ΔE 13.4 for normal vision**, under the 15 floor — a
  five-step yellow ramp would be drawing distinctions nobody can see, colour-blind or
  not. At three steps the worst adjacent pair is **ΔE 15.0 normal / 10.0 protan**,
  which passes. The scale is as fine as the eye allows and no finer.
- **`--heat-over` carries paper text, not ink.** This is the single documented
  exception to "text on accent fills is always `--ink`". Ink reaches only **3.69:1**
  on `#8F6400` and fails; paper reaches 4.66:1 and passes. The rule exists to
  guarantee legibility, and here legibility is what breaks it. Anywhere else, ink.

The fills sit under 3:1 against the page, which obliges **visible labels and a table
view** — so every cell renders its day number *and* its amount, today is marked by
border weight rather than hue, and the block has a "Show as a table" toggle. That
relief is a requirement of using these fills at all, not a nice extra.

When the user has set neither an allowance nor a monthly budget the server returns
`baseline.descriptive`, and the legend stops claiming to judge pace — the steps then
describe magnitude against the user's own busiest day. There is no pace to be over
until someone says what there is to spend, and inventing one is exactly what the
safe-to-spend card refuses to do.
- **Borders carry state, so they must survive forced-colors mode.** Use
  `border` and `outline` for structure, never `box-shadow` alone — Windows
  high-contrast mode drops shadows and the blocks would merge into the page.
- **Every table-replacing chart** (calendar heatmap, segmented bars) has an
  accessible table equivalent; given §4 makes tables the default, this is usually
  just un-hiding the data already there.
- **Motion** — the auth rotation, press translations, hover lifts, Wrapped
  transitions — all respect `prefers-reduced-motion`. Press feedback falls back to a
  border-width change rather than translation.
- **Touch targets** 44×44px minimum; the thick borders are part of the target, not
  padding around it.

---

> **Status (2026-12-04).** Recorded as docs-only on 2026-11-26, then **implemented**
> across every routed screen in its own commit: login, dashboard, assistant,
> add-spend, and the v1 holding page. It landed *after* Phase 3, so it was a re-skin
> of existing screens rather than greenfield work.
>
> Two corrections this document owes to that build, both found by rendering the real
> app in headless Chromium rather than by reading the markup:
>
> 1. §4 said progress "continues in `--acc-coral`" past 100%, which the first
>    implementation read as *the whole bar turns coral*. A budget at 126% then threw
>    away the fact that most of it was spent legitimately. The bar **rescales** so the
>    whole spend fits and the first 100% stays teal; only the overflow is coral.
> 2. §5 capped the column at 720px but said nothing about a table inside it. Three
>    columns do not fit 390px, and the column that fell off was Amount — the one
>    people open the screen for. **Below `sm`, a table drops its least important
>    column into another cell rather than scrolling horizontally.**
>
> What the code added beyond this document: legacy colour tokens (`--color-surface`,
> `--color-on-surface`, …) are **remapped, not removed**, because unported screens
> still reference them and a stale `bg-surface` would paint near-black text on a
> near-black panel now that the app is light.
