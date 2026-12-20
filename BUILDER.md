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
