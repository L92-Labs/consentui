# Design tools v2

Three additions to the visual builder. None of them changes the SDK, the
brand schema or saved configs: they only write fields that already exist.

## 65 templates and a gallery filter

`public/looks.js` grows from 31 to 65 looks. The 1.9 order is unchanged:
Orselle first, then the 1.6 and 1.9 looks, then the 34 new `looks20` looks,
and Dusk last. Every look passes `validBrand()`, and each one has a distinct
theme, position and brand. Each new look has no `fail` finding in
`auditBrand()`. Its accent reaches 4.5:1 against white text, and any custom
surface/ink pair reaches 7:1. The new set covers all 7 layouts and the light,
dark and auto themes. It uses the bundled font, logos and illustrations, and
the device, preference and safe part styles.

`cards(root, choose)` keeps its signature. It now puts a filter bar
(`.look-filter`, `role="group"`) before the list, with the filters All,
Light, Dark, Bars, Panels, Modals and Brand assets, and a polite
"N of 65 templates" count. A filter only sets `hidden` on cards, so the cards
stay in the DOM in list order. Groups come from `lookGroups(look)` and are
never stored. The bar loads `/builder3.css` if the page does not have it yet,
which covers both the banner gallery and the editor's template picker.

## Palette from a site screenshot (local only)

**Builder 3.0 → Palette from screenshot.** To add a PNG, JPEG, WebP or GIF of
up to 20 MB, choose it, drop it on the zone, or focus the zone and paste it.

- The file is decoded in the tab with `createImageBitmap`, drawn on a canvas
  of at most 160 px, read with `getImageData` and then dropped. It is never
  uploaded, fetched, written to storage, or turned into an object or data URL.
  The tab's CSP (`img-src 'self'`) needs no change.
- `extractColors(rgba)` groups pixels into 4-bit buckets, merges colors closer
  than 36 RGB units, and returns up to 8 colors with their share of the image.
  Transparent pixels and colors under 0.2% are ignored.
- `suggestPalettes(colors)` returns up to 4 palettes. The surface is the main
  neutral color, or the most common color if there is no neutral. The ink is
  the color with the most contrast against the surface, moved toward black or
  white until it reaches 7:1. The accents are saturated colors with distinct
  hues. `accessibleAccent()` darkens each one, keeping its hue, until white
  text reaches 4.5:1, and the row says when it did.
- Each row shows the button and text contrast ratios. **Use accent** sets the
  action color only. **Use all** also sets the background and text color. Both
  write the existing `#accent`, `#surface` and `#ink` fields, so undo, drafts,
  the preview and the audit see the change. Rows are checked with
  `validBrand()` before they are applied.
- Status messages go to the panel's polite live region. **Clear screenshot**
  removes the preview and the suggestions and returns focus to the file input.

## Revision design comparison

Under **Drafts and previous versions → Browse history**, each revision row
keeps **Load** as its first button and adds **Compare**. The comparison
(`#versionsCompare`) shows:

- two small notice mockups (layout, position, theme, surface/ink, accent,
  corners, font, shadow, border), drawn through the CSSOM and labelled with
  `role="img"`;
- a table of changed design settings, built by `designDiff(a, b)` from
  `versions.js`: theme, position and every brand field, with nested device,
  preference and part styles compared one value at a time (for example
  `devices.mobile.layout`). Colors get swatches, and the summary is announced;
- the non-design settings that also differ (name, origin, vendors and so on);
- **Compare with**: the editor (unsaved changes, read live) or any other
  revision;
- **Load vN in the editor**, which uses the same confirmation as Load. Close
  returns focus to the row's Compare button.

Nothing is published or saved by comparing.

## Tests

`tests/design20.spec.js` covers:

- the 1.9 order with Dusk last, 60+ distinct valid templates and their
  contrast floors, and the gallery filter;
- palette math on synthetic pixels;
- a synthetic site screenshot added by file input, drop and paste, with no
  network request during analysis, accessible results, Use all and Use
  accent, nothing stored, refusal of a file that is not an image, and Clear;
- comparing a revision with the editor and with another revision, live
  editor changes, Close focus, and Load.

Evidence is written to `.wrangler/design20/`.

# Visual builder 3.0 (ConsentUI 1.9)

The **Builder 3.0** panel sits under *Appearance & layout*. It is created by
`public/builder3.js` (styles in `public/builder3.css`, injected on demand) and
edits brand fields that 1.8 had no control for. Every field is optional and
stored in `config.brand`, so saved configs, undo/redo, recovery drafts,
templates and the visitor SDK read the same design. Designs saved before 1.9
validate and render exactly as before.

## Brand fields added in 1.9

| Field | Shape | Rules |
| --- | --- | --- |
| `typeface` | `{ family, src?, fallback? }` | family `^[A-Za-z][A-Za-z0-9 -]{0,39}$`; `src` same-site path ending `.woff2`/`.woff`, loaded with `FontFace` (`display: swap`); fallback `system`/`serif`/`mono` |
| `illustration` | `"/path.svg"` | same-site path, `.svg .png .webp .jpg`, no `..`; decorative (`alt=""`) |
| `order` | 3–5 blocks | must hold `heading`, `message`, `policy`; may add `logo`, `illustration`. Without them in `order` the logo stays first (1.8 behavior) |
| `devices` | `{ mobile?, tablet?, desktop? }` | each: `layout radius(0–32) fontSize(14–20) width(280–760) margin(0–40) spacing align(start/center) hideIllustration` |
| `prefs` | `{ control?, cards?, columns? }` | control `switch` (default) / `checkbox` / `pill`; native checkbox semantics are kept |
| `parts` | `{ part: { prop: value } }` | the safe CSS subset below |
| `preset` | name | `^[A-Za-z0-9 ._-]{1,40}$`, informational |

Device detection on visitor sites: phone `≤ 640px`, tablet `641–1023px`,
desktop `≥ 1024px`, with live `matchMedia` updates. Previews can force it with
`mountConsent({ device })`, a `data-device` ancestor, or a `.screen[data-width]`
ancestor (the dashboard preview).

## Safe CSS subset

`parts` targets `dialog heading message policy button primary preferences
launcher`. Allowed properties (`safeCss` in `src/brand.ts`): `color`,
`background-color`, `border-color` (six-digit hex),
`border-style`, `border-width`, `border-radius`, `padding`, `gap` (px/em/rem/%),
`font-weight`, `font-style`, `font-size` (1–2em, 14–28px), `line-height`,
`letter-spacing`, `text-transform`, `text-align`, `text-decoration-line`,
`text-underline-offset`, `box-shadow: none`. At most 12
declarations a part, 40 characters a value. `url()`, `var()`, `expression`,
`!important`, `;`, braces and selectors fail validation. Values are written
with `element.style.setProperty()` on ConsentUI's own elements only: no
stylesheet is ever added, so the host page cannot be styled. Part colors must
keep 4.5:1 text contrast against the notice and button backgrounds.

Set text and background colors together. Use the theme controls for the dialog and preferences. The primary style applies equally to acceptance and refusal. Built-in `/b3/*.svg` files and `/schibsted.woff2` resolve against the SDK host. When serving your own bundle, copy those files to that origin and allow them in your image and font policy. Other custom paths resolve against the publisher.

## Panel

| Section | Pointer | Keyboard |
| --- | --- | --- |
| Composition | drag a block onto another | focus a block, Alt+↑/↓; or the ↑/↓ buttons. Moves are announced |
| Brand assets | font family (Schibsted Grotesk bundled), font file, illustration gallery (`/b3/*.svg`) or custom path, logo gallery | standard form controls |
| Device styles | Phone / Tablet / Desktop also switch the canvas viewport | radio group, ←/→ |
| Preferences | control, card rows, columns | |
| Element styles | element + `property: value` lines; invalid lines set `aria-invalid` and explain why | |
| Accessibility | live `auditBrand()` findings (pass/check/fix) with a polite summary | |
| Design presets | Save, Apply, Delete, Export/Import JSON | |

Presets live in `localStorage["cu-b3-presets"]` (brand only, at most 40,
validated on read and import). They hold no project, origin or account data.

## Gallery

`public/looks.js` has 65 looks: Orselle first, the 12 1.6 looks, 18 1.9
looks (`looks3`), 34 design tools v2 looks (`looks20`) and Dusk last. Each
passes `validBrand()` and is distinct. Assets: `public/b3/` (6 illustrations,
3 logos). See *Design tools v2* above for the filter bar.

## SDK exports (src/brand.ts)

`validBrand` (extended), `cleanBrand(b)` (validated copy with known keys only,
for storage), `auditBrand(b, theme)`, `safeCss`, `safeDeclarations`,
`deviceQueries`, `devices`, `layouts`, `parts`.

## Tests

`tests/builder19.spec.js`: old designs unchanged, safe CSS refusals and scoping,
device styles on resize, custom font + composition + preference styles on a
synthetic visitor site, 30+ gallery looks, audit, and the panel (drag,
Alt+Arrow, devices, safe CSS, presets).

# Visual builder 2.0 (ConsentUI 1.7)

The Projects canvas now edits the notice directly. Every new control is created
by `public/builder-plus.js` and styled by `public/builder-plus.css`, using the
Orselle tokens from `studio.css`. The 1.6 controls are unchanged: Templates,
undo/redo, block order, click-to-focus, Save draft and the inspector.

## What you can do on the canvas

| Action | Pointer | Keyboard |
| --- | --- | --- |
| Focus the matching field | Click any part of the notice (as in 1.6) | Tab to the part, Enter |
| Edit the heading or introduction in place | Double-click it, or turn on **Edit text** and click/tap once | Focus it, F2 |
| Save or cancel an inline edit | Click elsewhere to save | Enter saves, Shift+Enter adds a line break in the introduction, Escape cancels |
| Move the notice | Drag the grip at the top of the notice. It snaps to the left, center or right third and shows guides while you drag | Focus the grip (a slider): arrow keys, Home or End |
| Undo or redo | Undo and redo buttons in the canvas bar | Ctrl/⌘+Z, Ctrl/⌘+Shift+Z or Ctrl+Y outside text fields |

Inline edits follow the language the canvas shows. With a French locale or a
regional French rule, the edit is saved to the French wording, and the
inspector switches to French, just as clicking the heading does. Empty text is
refused and the previous text is kept. The length limits match the inspector
(heading 120, introduction 500).

## Undo and redo

When the dashboard passes hooks (below), each history step is a full, validated
config read through the dashboard's own `config()`. Undo therefore covers
wording, vendors, purposes, rules and design. In 1.6 it covered only brand,
position and theme. Typing is grouped after a 0.7 s pause. Incomplete
settings, such as broken rules JSON, are skipped until they are valid again.
The history holds 100 steps. The undo button names the step, for example
"Undo heading text (fr)", and each undo or redo is announced in a polite live
region. Preview-only choices (preview region, copy language, viewport and
backdrop) are never undone. When you press Ctrl+Z inside a text field, the
browser undoes the typing in that field.

## Recovery drafts (private, this tab)

- Stored only in `sessionStorage`, so they stay in this tab and are cleared when
  it closes. Nothing is written to `localStorage`, cookies or the server.
- Key: `cu-b17:<sha256(scope)[0:16]>:<projectId|new>:<revision>`. The scope is
  the workspace and the tab session handle, hashed in the browser. No secret,
  project name or origin appears in the key.
- Written only while there are unsaved changes, at most 64 KiB, and kept for at
  most 7 days.
- After a reload in the same tab and account scope, a bar offers **Restore** or
  **Discard**. Restoring is a single undo step. Nothing is published.
- Removed when you leave the project (after confirming that changes will be
  discarded), when a new revision is published, or when you sign out
  (`forget()`). A draft is offered only for the same workspace and revision it
  was made from.
- Sample projects never persist anything.

## Server draft autosave (opt-in)

**Autosave draft** is a switch in the publish bar. It is off by default and
resets for each project and revision. It appears only for saved projects you
can edit, and never for sample or new projects.

- It uses the existing `PUT /api/projects/:id/draft` with its optimistic
  `updated` token. Nothing is published.
- Before the first write it reads the saved draft. If another draft exists, you
  confirm before it is replaced. If you decline, the draft is kept and autosave
  stays off.
- It saves 2.5 s after the last change, and only valid, changed configs.
- If another tab or teammate changes the draft, or someone publishes a new
  revision, the server returns 409 and autosave pauses. Nothing is overwritten.
- While this tab owns the draft, **Save draft** and **Discard draft** reuse its
  token, so they never conflict with autosave.

## Dashboard hooks

`builder(design, field, changed)` keeps the 1.6 behavior. A fourth argument
turns on 1.7:

```js
const styleHistory = builder(design, field, () => setDirty(true), {
  api, status, read: config, apply: populate,
  project: () => current, sample: () => sample,
  dirty: () => dirty, busy: () => publishing,
  scope: () => (workspace || "personal") + "|" + (tabHandle || key),
});
// On sign-out, before location.reload():
styleHistory.forget();
```

Use `tabHandle` before `key` in the scope. After a sign-in with a key, the
dashboard holds the raw key, and after a reload it holds `cu_tab:<handle>`.
Only the tab handle stays the same across the reload.

## Tests

`tests/builder17.spec.js` covers the following:

- Inline editing: click-to-focus, double-click, F2, Escape and empty text,
  locale handling and Edit text mode.
- Snapping by drag and by keyboard, with shortcut undo.
- Full undo of settings other than design.
- Recovery scoping: the key format, reload with Restore, purge on publish, and
  isolation between tabs.
- Autosave: off by default, decline keeps someone else's draft, consent adopts
  it, manual save reuses the token, and a concurrent writer pauses autosave
  without an overwrite.
- Layout fit on desktop, tablet and mobile.

Test output goes to `.wrangler/builder17/`.

## Builder 4 (alpha.3)

- **Templates:** `looks4` in `public/looks.js` adds 36 looks (101 total), after
  `looks20` and before Dusk. Same bar: `validBrand`, no audit fails, accent
  ≥4.5:1 on white, custom surface/ink ≥7:1, all 7 layouts and 3 themes.
- **Responsive previews:** the Builder 3.0 panel shows desktop (1024), tablet
  (768) and phone (375) tiles side by side. Each tile merges the brand with
  that device's overrides, so device styles are checked at a glance.
- **Agency design system:** *Export design system* writes
  `{ kind: "consentui-design-system", version: 1, brand }`. Import rejects
  other files and any brand that fails `validBrand`, then applies only design
  fields (assets, composition, devices, prefs, parts, surface/ink). Purposes,
  vendors, text and consent history never change.
- Tests: `tests/builder4.spec.js`; `tests/design20.spec.js` now pins looks20
  by position instead of "everything before Dusk".
