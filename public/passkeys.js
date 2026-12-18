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
  const rows = node("div");
  list.append(banner, rows);
  let active, dialog;
  function reset() {
    active = null;
    dialog?.close();
    dialog?.remove();
    dialog = null;
    banner.textContent = "";
    rows.replaceChildren();
    add.hidden = revoke.hidden = true;
    add.disabled = revoke.disabled = false;
  }

  function message(text) {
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
      form.append(head, hint);
      const input = node("input");
      if (field) {
        const label = node(
          "label",
          field === "password" ? "Workspace recovery key" : "Passkey name",
        );
        input.type = field;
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
    revoke.hidden = account.session;
    rows.replaceChildren();
    if (!items.length)
      rows.append(
        node(
          "p",
          "No passkeys yet on this domain. Keep your recovery key somewhere safe.",
        ),
      );
    for (const item of items) {
      const row = node("div", "", "pk-row");
      const icon = node("span", "", "pk-icon");
      icon.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M14 14a6 6 0 1 0-4-4l-8 8v4h4v-3h3v-3h3z"/><circle cx="16" cy="8" r="1"/></svg>';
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
      controls.append(rename, remove);
      row.append(icon, info, controls);
      rows.append(row);
      if (item.id === focusId) account.focus = rename;
    }
  }

  async function act(account, action, item) {
    if (!account || account !== active || account.busy) return;
    account.busy = true;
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
      );
    } finally {
      proof = null;
      account.busy = false;
      if (active === account && saved) (account.focus || add).focus();
    }
  }
  add.onclick = () => act(active, "add");
  revoke.onclick = () => act(active, "all");
  return {
    reset,
    async load({ session, supported }) {
      reset();
      const account = (active = { session });
      banner.textContent = "Checking passkeys…";
      try {
        await refresh(account);
        if (active !== account) return;
        add.hidden = !supported;
        banner.textContent = supported
          ? ""
          : "Use a passkey-capable browser to register another device.";
      } catch {
        if (active === account)
          banner.textContent =
            "Passkeys unavailable. Check your connection and the dashboard origin.";
      }
    },
  };
}
