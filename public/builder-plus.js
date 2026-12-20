// Visual builder 2.0 (ConsentUI 1.7): inline copy editing on the canvas,
// snap positioning, undo shortcuts, private recovery drafts and opt-in
// server draft autosave. Every control is created here; see BUILDER.md.
const $ = (id) => document.getElementById(id);
const PREFIX = "cu-b17:";
const WEEK = 7 * 864e5;
const LIMIT = 65536;
const SNAPS = ["left", "center", "right"];
const NAMES = { left: "Left", center: "Center", right: "Right" };
const COPY = { copyTitle: "Heading", copyIntro: "Introduction" };

function make(tag, props = {}, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props))
    if (k in node && typeof v !== "string") node[k] = v;
    else node.setAttribute(k, v);
  if (text != null) node.textContent = text;
  node.dataset.b17 = "";
  return node;
}
const clock = (t) =>
  new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
function textEntry(t) {
  if (!t?.closest) return false;
  if (t.isContentEditable || t.matches("textarea, select")) return true;
  return (
    t.matches("input") &&
    ![
      "checkbox",
      "radio",
      "button",
      "submit",
      "range",
      "color",
      "file",
    ].includes(t.type)
  );
}
const store = {
  get(k) {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      sessionStorage.setItem(k, v);
      return true;
    } catch {
      return false;
    }
  },
  drop(k) {
    try {
      sessionStorage.removeItem(k);
    } catch {}
  },
  keys() {
    try {
      return Object.keys(sessionStorage).filter((k) => k.startsWith(PREFIX));
    } catch {
      return [];
    }
  },
};
const hashes = new Map();
async function digest(scope) {
  if (!hashes.has(scope))
    hashes.set(
      scope,
      crypto.subtle
        .digest("SHA-256", new TextEncoder().encode("consentui-b17\n" + scope))
        .then((b) =>
          [...new Uint8Array(b).slice(0, 8)]
            .map((x) => x.toString(16).padStart(2, "0"))
            .join(""),
        ),
    );
  return hashes.get(scope);
}

export function plus({ hooks, field, changed, remember, load, undo, redo }) {
  const screen = $("gScreen"),
    notice = $("gNotice"),
    pane = $("canvasPane"),
    land = notice.parentElement,
    tools = pane.querySelector(".builder-tools");
  const live = make("p", {
    id: "b17Live",
    class: "b17-sr",
    role: "status",
    "aria-live": "polite",
  });
  pane.append(live);
  let liveTimer;
  function announce(text) {
    clearTimeout(liveTimer);
    live.textContent = "";
    liveTimer = setTimeout(() => (live.textContent = text), 30);
  }

  // ---------- Inline title and introduction editing ----------
  let mode = false,
    inline = null;
  const toggle = make(
    "button",
    {
      type: "button",
      id: "b17Inline",
      class: "b17-toggle",
      "aria-pressed": "false",
      title: "Edit heading and introduction on the canvas (double-click or F2)",
    },
    "Edit text",
  );
  $("browseLooks").after(toggle);
  toggle.onclick = () => {
    mode = !mode;
    toggle.setAttribute("aria-pressed", String(mode));
    screen.classList.toggle("b17-text-mode", mode);
    announce(
      mode
        ? "Text editing on. Select the heading or introduction to edit it in place."
        : "Text editing off. Clicks open the matching field.",
    );
  };
  const target = (e) => {
    const b = e.target.closest?.("[data-edit]");
    return b && COPY[b.dataset.edit] && notice.contains(b) ? b : null;
  };
  screen.addEventListener(
    "click",
    (e) => {
      const b = target(e);
      if (!b || !mode) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      start(b);
    },
    true,
  );
  screen.addEventListener("dblclick", (e) => {
    const b = target(e);
    if (!b) return;
    e.preventDefault();
    start(b);
  });
  screen.addEventListener("keydown", (e) => {
    const b = target(e);
    if (b && e.key === "F2") {
      e.preventDefault();
      start(b);
    }
  });
  for (const key of Object.keys(COPY)) {
    const b = notice.querySelector(`[data-edit="${key}"]`);
    b?.setAttribute("aria-keyshortcuts", "F2");
    b?.setAttribute("aria-description", "Press F2 to edit on the canvas");
  }
  function syncLang(lang) {
    const select = $("copyLang");
    if (select.value === lang || !select.querySelector(`[value="${lang}"]`))
      return;
    select.value = lang;
    select.dispatchEvent(new Event("change"));
  }
  function place() {
    if (!inline) return;
    const { box, input, button } = inline;
    const type = getComputedStyle(button);
    for (const key of [
      "fontFamily",
      "fontSize",
      "fontWeight",
      "letterSpacing",
      "lineHeight",
      "textAlign",
    ])
      input.style[key] = type[key];
    if (input.tagName === "INPUT") input.style.height = box.offsetHeight + "px";
    input.style.left = box.offsetLeft + "px";
    input.style.top = box.offsetTop + "px";
    input.style.width = box.offsetWidth + "px";
    input.style.minHeight = box.offsetHeight + "px";
    if (input.tagName === "TEXTAREA") {
      input.style.height = "auto";
      input.style.height =
        Math.max(box.offsetHeight, input.scrollHeight) + "px";
    }
  }
  function mirror(value) {
    const source = $(inline.key);
    source.value = value;
    source.dispatchEvent(new Event("input"));
    changed();
  }
  function start(button) {
    if (inline || hooks.busy?.()) return;
    const key = button.dataset.edit,
      lang = notice.lang || "en";
    syncLang(lang);
    const source = $(key),
      before = source.value,
      name = COPY[key];
    const input = make(key === "copyTitle" ? "input" : "textarea", {
      class: "b17-inline",
      maxLength: source.maxLength > 0 ? source.maxLength : 500,
      "aria-label": name + " · " + lang + " · Enter saves, Escape cancels",
      spellcheck: "true",
      lang,
    });
    if (key === "copyTitle") input.type = "text";
    else input.rows = 1;
    input.value = before;
    inline = {
      key,
      button,
      input,
      before,
      name,
      lang,
      box: key === "copyTitle" ? button : button.parentElement,
    };
    button.classList.add("b17-hidden");
    notice.append(input);
    place();
    input.focus();
    input.select();
    input.oninput = () => {
      mirror(input.value);
      requestAnimationFrame(place);
    };
    input.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      } else if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        finish(true);
      }
    };
    input.onblur = () => finish(true);
    announce(
      "Editing " +
        name.toLowerCase() +
        " in " +
        lang +
        ". Enter saves, Escape cancels.",
    );
  }
  function finish(save) {
    if (!inline) return;
    const { input, button, before, name, lang } = inline;
    const value = input.value.trim();
    input.onblur = null;
    let message,
      saved = false;
    if (!save || !value) {
      if ($(inline.key).value !== before) mirror(before);
      message = save
        ? name + " cannot be empty · kept the previous text"
        : name + " edit cancelled";
    } else if (value !== before.trim()) {
      if (input.value !== value) mirror(value);
      message = name + " saved for " + lang;
      saved = true;
    }
    inline = null;
    input.remove();
    button.classList.remove("b17-hidden");
    if (saved) remember(name.toLowerCase() + " text (" + lang + ")");
    if (
      document.activeElement === document.body ||
      !document.activeElement ||
      document.activeElement === input
    )
      button.focus({ preventScroll: true });
    if (message) announce(message);
  }

  // ---------- Snap positioning ----------
  const guides = make("div", {
    class: "b17-guides",
    "aria-hidden": "true",
    hidden: true,
  });
  for (const snap of SNAPS)
    guides.append(make("i", { "data-snap": snap }, NAMES[snap]));
  land.append(guides);
  const help = make(
    "span",
    { id: "b17MoveHelp", class: "b17-sr" },
    "Drag, or use the arrow keys, to snap the notice left, center or right.",
  );
  const handle = make("div", {
    id: "b17Move",
    class: "b17-move",
    role: "slider",
    tabindex: "0",
    "aria-label": "Notice position",
    "aria-valuemin": "0",
    "aria-valuemax": "2",
    "aria-describedby": "b17MoveHelp",
    "aria-orientation": "horizontal",
    title: "Drag to snap left, center or right",
  });
  handle.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 16 6" width="16" height="6"><circle cx="2" cy="1" r="1"/><circle cx="8" cy="1" r="1"/><circle cx="14" cy="1" r="1"/><circle cx="2" cy="5" r="1"/><circle cx="8" cy="5" r="1"/><circle cx="14" cy="5" r="1"/></svg>';
  notice.prepend(handle);
  handle.after(help);
  const position = () =>
    SNAPS.includes(field("position").value) ? field("position").value : "left";
  function sync() {
    const value = screen.dataset.position || position();
    const index = Math.max(0, SNAPS.indexOf(value));
    handle.setAttribute("aria-valuenow", String(index));
    handle.setAttribute("aria-valuetext", NAMES[SNAPS[index]]);
  }
  new MutationObserver(sync).observe(screen, {
    attributes: true,
    attributeFilter: ["data-position"],
  });
  sync();
  function snapTo(value, how) {
    const radio = field("name").form.querySelector(
      `input[name="position"][value="${value}"]`,
    );
    if (!radio || hooks.busy?.()) return;
    if (!radio.checked) {
      radio.checked = true;
      radio.dispatchEvent(new Event("input", { bubbles: true }));
      radio.dispatchEvent(new Event("change", { bubbles: true }));
      changed();
      remember("position " + NAMES[value]);
    }
    sync();
    announce(
      "Notice " +
        (how === "drag" ? "snapped " : "moved ") +
        NAMES[value].toLowerCase(),
    );
  }
  handle.addEventListener("keydown", (e) => {
    const i = SNAPS.indexOf(position());
    const next = {
      ArrowLeft: i - 1,
      ArrowDown: i - 1,
      ArrowRight: i + 1,
      ArrowUp: i + 1,
      Home: 0,
      End: 2,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    snapTo(SNAPS[Math.min(2, Math.max(0, next))], "key");
  });
  let drag = null;
  function zone(x) {
    const r = land.getBoundingClientRect();
    return SNAPS[
      Math.min(
        2,
        Math.max(0, Math.floor(((x - r.left) / Math.max(1, r.width)) * 3)),
      )
    ];
  }
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || hooks.busy?.()) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, id: e.pointerId };
    guides.hidden = false;
    notice.classList.add("b17-dragging");
    handle.focus({ preventScroll: true });
  });
  handle.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    notice.style.translate = e.clientX - drag.x + "px 0";
    const snap = zone(e.clientX);
    for (const g of guides.children)
      g.classList.toggle("on", g.dataset.snap === snap);
  });
  function stop(e, commit) {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = Math.abs(e.clientX - drag.x) > 4;
    drag = null;
    notice.style.translate = "";
    notice.classList.remove("b17-dragging");
    guides.hidden = true;
    if (commit && moved) snapTo(zone(e.clientX), "drag");
  }
  handle.addEventListener("pointerup", (e) => stop(e, true));
  handle.addEventListener("pointercancel", (e) => stop(e, false));

  // ---------- Undo shortcuts ----------
  for (const [id, keys] of [
    ["undoStyle", "Control+Z Meta+Z"],
    ["redoStyle", "Control+Shift+Z Meta+Shift+Z Control+Y"],
  ])
    $(id).setAttribute("aria-keyshortcuts", keys);
  document.addEventListener("keydown", (e) => {
    if (
      !(e.ctrlKey || e.metaKey) ||
      e.altKey ||
      e.defaultPrevented ||
      e.isComposing
    )
      return;
    const k = e.key.toLowerCase();
    if (k !== "z" && k !== "y") return;
    if (textEntry(e.target) || document.querySelector("dialog[open]")) return;
    const form = field("name").form;
    if (!form || form.hidden || $("projectsView")?.hidden || form.inert) return;
    if (e.target !== document.body && !form.contains(e.target)) return;
    e.preventDefault();
    if (k === "y" || e.shiftKey) redo();
    else undo();
  });

  // ---------- Private recovery drafts (sessionStorage, this tab only) ----------
  let gen = 0,
    bound = null, // { id, revision, sample, key: Promise<string>, value?: string }
    persistTimer,
    offered = new Set();
  for (const k of store.keys()) {
    try {
      const v = JSON.parse(store.get(k));
      if (v?.v !== 1 || !(Date.now() - v.at < WEEK)) store.drop(k);
    } catch {
      store.drop(k);
    }
  }
  const recover = make("div", {
    id: "b17Recover",
    class: "b17-recover",
    role: "region",
    "aria-label": "Recovered changes",
    hidden: true,
  });
  const recoverText = make("p");
  const restore = make(
    "button",
    { type: "button", class: "b17-primary" },
    "Restore",
  );
  const discard = make("button", { type: "button" }, "Discard");
  recover.append(recoverText, restore, discard);
  pane.querySelector(".canvasBar").after(recover);
  function keyFor(project) {
    const scope = String(hooks.scope?.() ?? "");
    if (!scope || !crypto.subtle) return Promise.resolve(null);
    return digest(scope).then(
      (h) =>
        PREFIX +
        h +
        ":" +
        (project?.id || "new") +
        ":" +
        (project?.revision || 0),
    );
  }
  function bind() {
    const project = hooks.project?.() || null,
      sample = !!hooks.sample?.();
    const id = sample ? "sample" : project?.id || "new",
      revision = project?.revision || 0;
    if (
      bound &&
      bound.id === id &&
      bound.revision === revision &&
      bound.sample === sample
    )
      return false;
    const old = bound;
    const next = {
      id,
      revision,
      sample,
      key: sample ? Promise.resolve(null) : keyFor(project),
    };
    next.key.then((k) => (next.value = k));
    bound = next;
    // Leaving a project (discard confirmed, publish, switch) ends its recovery draft.
    if (old && !old.sample && (old.id !== id || old.revision !== revision))
      old.key.then((k) => k && store.drop(k));
    return true;
  }
  function payload() {
    if (!bound || bound.sample || hooks.sample?.() || !hooks.dirty?.())
      return null;
    let config;
    try {
      config = hooks.read();
    } catch {
      return null;
    }
    const value = JSON.stringify({ v: 1, at: Date.now(), config });
    return value.length <= LIMIT ? value : null;
  }
  async function persist() {
    const g = gen,
      b = bound;
    const value = payload();
    if (!value) return;
    const k = b.value ?? (await b.key);
    if (k && g === gen && b === bound) store.set(k, value);
  }
  function flush() {
    clearTimeout(persistTimer);
    const value = payload();
    if (value && bound?.value) store.set(bound.value, value);
  }
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
  async function offer() {
    const g = gen,
      b = bound;
    recover.hidden = true;
    if (b.sample) return;
    const k = await b.key;
    if (!k || g !== gen || offered.has(k)) return;
    offered.add(k);
    let saved;
    try {
      saved = JSON.parse(store.get(k));
    } catch {}
    if (
      !saved ||
      saved.v !== 1 ||
      !(Date.now() - saved.at < WEEK) ||
      typeof saved.config !== "object"
    ) {
      if (saved !== undefined) store.drop(k);
      return;
    }
    let now;
    try {
      now = JSON.stringify(hooks.read());
    } catch {}
    if (JSON.stringify(saved.config) === now) return store.drop(k);
    recoverText.textContent =
      "Unsaved changes from " +
      clock(saved.at) +
      " were kept in this tab. Nothing was published.";
    recover.hidden = false;
    restore.onclick = () => {
      recover.hidden = true;
      if (g === gen && load(saved.config, "recovered changes")) {
        announce("Recovered changes restored. Review before publishing.");
        hooks.status?.(
          "Recovered changes restored. Review and publish when ready.",
          "ok",
        );
      }
    };
    discard.onclick = () => {
      recover.hidden = true;
      store.drop(k);
      announce("Recovered changes discarded.");
    };
  }

  // ---------- Opt-in server draft autosave ----------
  let auto = false,
    token = null, // `updated` of the server draft this tab created or adopted
    owner = null, // project the token belongs to
    saving = false,
    again = false,
    pushed = "",
    pushTimer;
  const autosave = make("button", {
    type: "button",
    id: "b17Autosave",
    class: "b17-switch",
    role: "switch",
    "aria-checked": "false",
    hidden: true,
    title: "Save a private server draft after each pause. Never publishes.",
  });
  autosave.append(make("span", { class: "b17-label" }, "Autosave draft"));
  const note = make("span", {
    id: "b17SaveNote",
    class: "b17-note",
    role: "status",
    "aria-live": "polite",
  });
  const draftLink = $("draftLink");
  draftLink.before(autosave, note);
  const path = (p) => "projects/" + p.id + "/draft";
  function available() {
    const p = hooks.project?.();
    return (
      !!p &&
      !hooks.sample?.() &&
      !$("versions").hidden &&
      !$("saveDraft").disabled
    );
  }
  function setAuto(on, text) {
    auto = on;
    autosave.setAttribute("aria-checked", String(on));
    if (text !== undefined) note.textContent = text;
  }
  function ui() {
    autosave.hidden = !available();
    if (autosave.hidden && auto) setAuto(false, "");
  }
  const same = (a, b) =>
    !!a && !!b && a.id === b.id && a.revision === b.revision;
  function owns(p) {
    return token !== null && same(owner, p);
  }
  autosave.onclick = async () => {
    if (auto) {
      setAuto(false, "Autosave off");
      return;
    }
    const p = hooks.project?.(),
      g = gen;
    if (!available()) return;
    note.textContent = "Checking saved draft…";
    try {
      const draft = await hooks.api(path(p));
      if (g !== gen || !same(p, hooks.project?.())) return;
      if (draft && !(owns(p) && draft.updated === token)) {
        let equal = false;
        try {
          equal = JSON.stringify(hooks.read()) === JSON.stringify(draft.config);
        } catch {}
        if (
          !equal &&
          !confirm(
            "A saved draft already exists" +
              (draft.revision !== p.revision ? " for an older revision" : "") +
              " (" +
              clock(draft.updated) +
              "). Autosave will replace it with the editor contents. Continue?",
          )
        ) {
          setAuto(false, "Autosave off · saved draft kept");
          return;
        }
        token = draft.updated;
        owner = p;
        if (equal) pushed = JSON.stringify(draft.config);
      } else if (!draft) {
        token = null;
        owner = p;
      }
      setAuto(true, "Autosave on · private draft, not published");
      announce(
        "Autosave on. Drafts save after each pause and are never published.",
      );
      schedule(0);
    } catch (e) {
      if (g === gen)
        setAuto(
          false,
          e.status === 403
            ? "Autosave unavailable for this role"
            : "Autosave unavailable · try again",
        );
    }
  };
  function schedule(delay = 2500) {
    clearTimeout(pushTimer);
    if (auto) pushTimer = setTimeout(() => push(false), delay);
  }
  async function push(force) {
    const p = hooks.project?.(),
      g = gen;
    if ((!auto && !force) || !available() || hooks.busy?.()) return false;
    if (!force && !same(p, owner)) return false;
    if (!force && !hooks.dirty?.()) return false;
    let config;
    try {
      config = hooks.read();
    } catch (e) {
      if (force) throw e;
      note.textContent = "Autosave waits for valid settings";
      return false;
    }
    const body = JSON.stringify(config);
    if (!force && body === pushed) return false;
    if (saving) {
      again = true;
      return false;
    }
    saving = true;
    note.textContent = "Saving draft…";
    try {
      const result = await hooks.api(path(p), "PUT", {
        revision: p.revision,
        updated: owns(p) ? token : null,
        config,
      });
      if (g !== gen || !same(p, hooks.project?.())) return false;
      token = result.updated;
      owner = p;
      pushed = body;
      note.textContent =
        (auto ? "Draft autosaved " : "Draft saved ") + clock(result.updated);
      return true;
    } catch (e) {
      if (g !== gen) return false;
      if (e.status === 409) {
        setAuto(
          false,
          "Autosave paused · the saved draft or revision changed elsewhere",
        );
        hooks.status?.(
          "Autosave paused: the saved draft changed in another tab or a newer revision was published. Nothing was overwritten.",
          "warn",
        );
        announce("Autosave paused. Nothing was overwritten.");
      } else
        note.textContent = "Draft not saved · retries after your next change";
      if (force) throw e;
      return false;
    } finally {
      saving = false;
      if (again) {
        again = false;
        schedule();
      }
    }
  }
  // While this tab owns the server draft, the manual buttons use its token.
  document.addEventListener(
    "click",
    async (e) => {
      const b = e.target.closest?.("#saveDraft, #dropDraft");
      const p = hooks.project?.();
      if (!b || b.disabled || !owns(p)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      try {
        if (b.id === "saveDraft") {
          clearTimeout(pushTimer);
          if (await push(true))
            hooks.status?.(
              "Draft saved. The published notice is unchanged.",
              "ok",
            );
          return;
        }
        if (!confirm("Permanently delete this saved draft?")) return;
        const g = gen;
        await hooks.api(path(p), "DELETE", {
          revision: p.revision,
          updated: token,
        });
        if (g !== gen) return;
        token = null;
        pushed = "";
        setAuto(false, "Draft discarded · autosave off");
        hooks.status?.("Draft discarded.", "ok");
      } catch (error) {
        hooks.status?.(error.message, "error");
      }
    },
    true,
  );

  return {
    announce,
    editing: () => !!inline,
    touch() {
      clearTimeout(persistTimer);
      persistTimer = setTimeout(persist, 600);
      schedule();
    },
    reset() {
      if (inline) finish(false);
      const moved = bind();
      ui();
      if (!moved) return;
      gen++;
      clearTimeout(persistTimer);
      clearTimeout(pushTimer);
      token = null;
      owner = null;
      pushed = "";
      again = false;
      setAuto(false, "");
      offer();
    },
    forget() {
      gen++;
      clearTimeout(persistTimer);
      clearTimeout(pushTimer);
      for (const k of store.keys()) store.drop(k);
      offered.clear();
      hashes.clear();
      bound = null;
      token = owner = null;
      recover.hidden = true;
      setAuto(false, "");
    },
  };
}
