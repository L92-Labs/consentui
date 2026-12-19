import { passkey } from "./access.js";

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function button(label, action, className) {
  const b = node("button", label, className);
  b.type = "button";
  b.onclick = action;
  return b;
}

function glyph(path) {
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("class", "i pk-glyph");
  const stroke = document.createElementNS(icon.namespaceURI, "path");
  stroke.setAttribute("d", path);
  icon.append(stroke);
  return icon;
}
const keyPath = "M14 14a6 6 0 1 0-4-4l-8 8v4h4v-3h3v-3h3zM16 8h.01";
const removePath = "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7";
const editPath = "M15 5l4 4M4 20l5-1L21 7l-4-4L5 15z";

const date = (time) =>
  new Date(time).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

export function managePasskeys({
  api,
  status,
  hasChanges,
  signingOut,
  signedOut,
}) {
  const list = document.getElementById("passkeyList");
  const add = document.getElementById("attach");
  const revoke = document.getElementById("revoke");
  const banner = node("p", "", "pk-note");
  banner.setAttribute("role", "status");
  const rows = node("div", "", "pk-rows");
  const bulk = node("div", "", "pk-bulk");
  const help = node("div");
  help.append(
    node("strong", "Lost access to a device?"),
    node(
      "p",
      "Remove its passkey above, or revoke all passkeys across every dashboard domain. Keep your recovery key handy.",
    ),
  );
  bulk.append(help, revoke);
  const retry = button("Try again", () => load(active), "pk-retry");
  const sessions = node("details", "", "fold");
  sessions.append(node("summary", "Active sessions"));
  const log = node("div");
  sessions.append(log);
  async function showSessions(account) {
    if (!account) return;
    log.replaceChildren(node("p", "Checking sessions…"));
    try {
      const items = await api("auth/sessions");
      if (active !== account) return;
      log.replaceChildren();
      for (const item of items)
        log.append(
          node(
            "p",
            item.label +
              (item.current ? " · This session" : "") +
              " · Expires " +
              date(item.expires),
          ),
        );
      if (!items.length) log.append(node("p", "No active browser sessions."));
      if (items.some((s) => s.current) && items.some((s) => !s.current)) {
        const revokeOthers = button("Sign out other sessions", async () => {
          if (
            active !== account ||
            !confirm("Sign out all other dashboard sessions on this domain?")
          )
            return;
          revokeOthers.disabled = true;
          try {
            await api("auth/sessions", "POST", { action: "revokeOthers" });
            if (active === account) await showSessions(account);
          } catch {
            if (active === account)
              log.textContent = "Session update failed. Reopen to retry.";
          }
        });
        log.append(revokeOthers);
      }
    } catch {
      if (active === account)
        log.textContent = "Could not list active sessions. Reopen to retry.";
    }
  }
  sessions.ontoggle = () => {
    if (sessions.open) showSessions(active);
  };
  list.append(banner, retry, rows, bulk, sessions);
  add.prepend(glyph("M12 5v14M5 12h14"));
  let active, dialog;
  function reset() {
    active = null;
    sessions.open = false;
    log.replaceChildren();
    dialog?.close();
    dialog?.remove();
    dialog = null;
    banner.textContent = "";
    rows.replaceChildren();
    add.hidden = revoke.hidden = bulk.hidden = retry.hidden = true;
    list.removeAttribute("aria-busy");
    delete banner.dataset.tone;
    add.disabled = revoke.disabled = false;
  }

  function message(text, tone = "success") {
    banner.dataset.tone = tone;
    banner.textContent = text;
    status(text);
  }

  // A fresh dialog for each action keeps secrets out of form state after dismissal.
  function prompt(title, text, submit, field, value = "") {
    return new Promise((resolve) => {
      const box = (dialog = node("dialog", "", "pk-dialog"));
      const form = node("form");
      const head = node("h2", title);
      head.id = "pk-title";
      box.setAttribute("aria-labelledby", head.id);
      const hint = node("p", text);
      hint.id = "pk-hint";
      box.setAttribute("aria-describedby", hint.id);
      const mark = node("span", "", "pk-icon");
      mark.append(
        glyph(
          submit.startsWith("Remove")
            ? removePath
            : field === "text"
              ? editPath
              : keyPath,
        ),
      );
      form.append(mark, head, hint);
      const input = node("input");
      if (field) {
        const label = node(
          "label",
          field === "password" ? "Workspace recovery key" : "Passkey name",
        );
        input.type = field;
        if (field === "text") input.placeholder = "e.g. Work laptop";
        else input.autocapitalize = "none";
        input.required = true;
        input.autocomplete = "off";
        input.spellcheck = false;
        input.maxLength = 64;
        input.pattern = field === "password" ? "[a-f0-9]{64}" : ".*\\S.*";
        input.title =
          field === "password"
            ? "Enter your 64-character recovery key."
            : "Enter a name.";
        input.value = value;
        label.append(input);
        form.append(label);
      }
      const controls = node("div", "", "pk-controls");
      const cancel = button("Cancel", () => box.close());
      const confirm = node(
        "button",
        submit,
        submit.startsWith("Remove") ? "pk-danger" : "pk-continue",
      );
      confirm.type = "submit";
      controls.append(cancel, confirm);
      form.append(controls);
      box.append(form);
      document.body.append(box);
      form.onsubmit = (e) => {
        e.preventDefault();
        const answer = field ? input.value.trim() : true;
        input.value = "";
        box.close();
        resolve(answer);
      };
      box.onclose = () => {
        input.value = "";
        box.remove();
        if (dialog === box) dialog = null;
        resolve(null);
      };
      box.showModal();
      if (field) {
        input.focus();
        input.select();
      } else cancel.focus();
    });
  }

  async function refresh(account, focusId) {
    const items = await api("auth/passkeys");
    if (active !== account) return;
    account.count = items.length;
    // The recovery key can revoke credentials from previous domains too.
    revoke.hidden = bulk.hidden = account.session;
    rows.replaceChildren();
    const header = node("div", "", "pk-heading");
    header.append(
      node("h3", items.length === 1 ? "1 passkey" : items.length + " passkeys"),
      node("span", location.hostname),
    );
    rows.append(header);
    if (!items.length) {
      const empty = node("div", "", "pk-empty");
      const icon = node("span", "", "pk-icon");
      icon.append(glyph(keyPath));
      const copy = node("div");
      copy.append(
        node("strong", "No passkeys yet"),
        node(
          "p",
          "Add one to sign in with a fingerprint, face scan or device PIN. Keep your recovery key in a safe place.",
        ),
      );
      empty.append(icon, copy);
      rows.append(empty);
    }
    for (const item of items) {
      const row = node("div", "", "pk-row");
      const icon = node("span", "", "pk-icon");
      icon.append(glyph(keyPath));
      const info = node("div", "", "pk-info");
      const duplicate = items.some(
        (other) => other.id !== item.id && other.label === item.label,
      );
      item.displayName = duplicate
        ? item.label + " · " + item.id.slice(-6)
        : item.label;
      const name = node("strong", item.displayName);
      info.append(name);
      if (item.current)
        info.append(node("span", "Current session", "pk-current"));
      const used = item.lastUsed
        ? "Last used " + date(item.lastUsed)
        : item.created
          ? "Not used yet"
          : "Last use unknown";
      info.append(
        node(
          "small",
          [
            item.created
              ? "Added " + date(item.created)
              : "Added before date tracking",
            used,
          ].join(" · "),
        ),
      );
      const controls = node("div", "", "pk-controls");
      const rename = button("Rename", () => act(account, "rename", item));
      const remove = button(
        "Remove",
        () => act(account, "remove", item),
        "pk-remove",
      );
      rename.setAttribute("aria-label", "Rename " + item.displayName);
      remove.setAttribute("aria-label", "Remove " + item.displayName);
      rename.prepend(glyph(editPath));
      remove.prepend(glyph(removePath));
      controls.append(rename, remove);
      row.append(icon, info, controls);
      rows.append(row);
      if (item.id === focusId) account.focus = rename;
    }
  }

  async function act(account, action, item) {
    if (!account || account !== active || account.busy) return;
    account.busy = true;
    list.setAttribute("aria-busy", "true");
    account.focus = null;
    let proof;
    const confirmKey = account.session ? "password" : null;
    const route = "auth/passkeys/" + item?.id;
    let saved;
    try {
      if (action === "rename") {
        const label = await prompt(
          "Rename passkey",
          "This name appears only in ConsentUI.",
          "Save name",
          "text",
          item.label,
        );
        if (active !== account || !label || label === item.label) return;
        await api(route, "PATCH", { label });
        saved = "Passkey renamed.";
      } else if (action === "add") {
        if (account.session) {
          proof = await prompt(
            "Add passkey",
            "Confirm ownership before registering another device.",
            "Continue",
            confirmKey,
          );
          if (active !== account || !proof) return;
        }
        banner.textContent = "Follow the prompt on your device…";
        delete banner.dataset.tone;
        list.removeAttribute("aria-busy");
        const result = await passkey((path, method, data) => {
          if (active !== account) throw Error("Account changed.");
          return api(path, method, proof ? { ...data, recovery: proof } : data);
        }, "attach");
        item = { id: result.id };
        saved = "Passkey added. Rename it to recognize it later.";
      } else if (action === "remove") {
        const warning = [
          item.current
            ? "Removing this passkey signs you out."
            : "Sessions using this passkey will end.",
          item.current && hasChanges()
            ? "Your unsaved project changes will be discarded."
            : "",
          account.count === 1
            ? "This is your last passkey. You’ll need your recovery key to sign in."
            : "",
          "The entry in your password manager stays there.",
        ]
          .filter(Boolean)
          .join(" ");
        proof = await prompt(
          "Remove “" + item.displayName + "”?",
          warning,
          "Remove passkey",
          confirmKey,
        );
        if (active !== account || !proof) return;
        if (item.current) signingOut(true);
        let result;
        try {
          result = await api(
            route,
            "DELETE",
            account.session ? { recovery: proof } : {},
          );
        } finally {
          if (item.current) signingOut(false);
        }
        if (active !== account) return;
        if (result.signedOut) {
          reset();
          signedOut();
          return;
        }
        saved = "Passkey removed.";
      } else {
        const ok = await prompt(
          "Remove all passkeys?",
          "This removes passkeys across all dashboard domains, including previous ones. All passkey sessions will end. You’ll need the recovery key to sign in.",
          "Remove all",
        );
        if (!ok || active !== account) return;
        await api("auth/revoke", "POST", {});
        saved = "All passkeys and sessions removed.";
      }
      proof = null;
      if (active !== account) return;
      await refresh(account, item?.id);
      if (active === account) message(saved);
    } catch (error) {
      if (active !== account) return;
      const cancelled = ["NotAllowedError", "AbortError"].includes(error.name);
      message(
        saved
          ? saved + " Refresh to reload the list."
          : cancelled
            ? "Passkey setup cancelled or timed out."
            : error.name === "InvalidStateError"
              ? "This authenticator is already registered. Choose a different device."
              : error.message,
        "error",
      );
    } finally {
      proof = null;
      account.busy = false;
      if (active === account) list.removeAttribute("aria-busy");
      if (active === account && saved) (account.focus || add).focus();
    }
  }
  add.onclick = () => act(active, "add");
  revoke.onclick = () => act(active, "all");
  async function load({ session, supported }) {
    reset();
    const account = (active = { session, supported });
    banner.textContent = "Checking passkeys…";
    try {
      await refresh(account);
      if (active !== account) return;
      add.hidden = !supported;
      banner.textContent = supported
        ? ""
        : "Use a passkey-capable browser to register another device.";
    } catch {
      if (active === account) {
        banner.dataset.tone = "error";
        banner.textContent =
          "Could not load passkeys. Check your connection and try again.";
        retry.hidden = false;
      }
    }
  }
  return { reset, load };
}
