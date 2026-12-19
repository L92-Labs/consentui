import { enterprisePanel } from "./enterprise.js";
export async function governance({
  api,
  run,
  status,
  workspace,
  projectsChanged,
  switchWorkspace,
}) {
  const root = document.getElementById("governance");
  const panel = document.createElement("section");
  root.replaceChildren(panel);
  const { role } = await api("workspace");
  const add = (tag, text, parent = panel, className = "") => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (className) el.className = className;
    parent.append(el);
    return el;
  };
  const action = (label, handler, parent, style) => {
    const button = add("button", label, parent, style);
    const submit = parent.tagName === "FORM";
    button.type = submit ? "submit" : "button";
    const execute = run(async () => {
      if (button.ariaBusy === "true") return;
      button.ariaBusy = "true";
      const group = button.closest("[data-tool]");
      const message = group?.querySelector(".ws-error");
      if (message) message.textContent = "";
      try {
        await handler();
      } catch (error) {
        if (!message?.isConnected) throw error;
        message.textContent = error.message;
        message.scrollIntoView({ block: "nearest" });
      } finally {
        button.ariaBusy = "false";
      }
    });
    if (submit) parent.onsubmit = execute;
    else button.onclick = execute;
    return button;
  };
  const feedback = (parent) => {
    parent.dataset.tool = "";
    add("p", "", parent, "ws-error").setAttribute("role", "alert");
  };
  const showKey = (reveal, text, key, hide, onHide) => {
    reveal.replaceChildren();
    const field = add("input", "", add("label", text, reveal));
    field.readOnly = true;
    field.spellcheck = false;
    field.autocomplete = "off";
    field.value = key;
    const buttons = add("div", "", reveal, "ws-actions");
    const copy = action(
      "Copy key",
      async () => {
        try {
          await navigator.clipboard.writeText(key);
          copy.textContent = "Copied";
        } catch {
          field.focus();
          field.select();
          throw Error("Copy the selected key manually.");
        }
      },
      buttons,
    );
    action(hide, onHide, buttons);
    field.focus();
    field.select();
  };

  const header = add("div", "", panel, "ws-header");
  add("h2", "Workspace access", header);
  add("span", "Your role: " + role, header, "ws-role");
  if (role !== "owner") {
    add(
      "p",
      role === "viewer"
        ? "You can read projects, drafts, history and receipts."
        : "You can edit drafts and publish projects that allow direct publication.",
    );
  }

  const invite = add("div", "", panel, "ws-invite");
  invite.hidden = role !== "owner";
  enterprisePanel({
    api,
    add,
    action,
    feedback,
    showKey,
    role,
    status,
    workspace,
    projectsChanged,
    switchWorkspace,
    panel,
  });
  if (role !== "owner") return { role };

  add("h3", "Invite a teammate", invite);
  add(
    "p",
    "Viewers can inspect projects and receipts. Editors can also change drafts and publish where allowed.",
    invite,
  );
  const form = add("form", "", invite, "ws-row");
  const label = add("input", "", add("label", "Teammate label", form));
  label.maxLength = 80;
  label.required = true;
  label.placeholder = "Name or team";
  const select = add("select", "", add("label", "Access level", form));
  select.add(new Option("Viewer", "viewer"));
  select.add(new Option("Editor", "editor"));
  const reveal = add("div", "", invite, "ws-key");
  feedback(invite);
  const list = add("ul", "", invite, "ws-list");
  list.setAttribute("aria-label", "Active invitations");
  async function listMembers() {
    const members = await api("workspace/members");
    list.replaceChildren();
    for (const member of members) {
      const item = add("li", "", list);
      const info = add("div", "", item);
      add("strong", member.label, info);
      add(
        "p",
        member.role + " · expires " + new Date(member.expires).toLocaleString(),
        info,
      );
      action(
        "Revoke access",
        async () => {
          if (!confirm("Revoke access for " + member.label + "?")) return;
          await api("workspace/members/" + member.id, "DELETE");
          reveal.replaceChildren();
          await listMembers();
          label.focus();
          status("Access revoked.");
        },
        item,
        "danger",
      );
    }
  }
  action(
    "Create 7-day invitation",
    async () => {
      if (!label.value.trim()) throw Error("Enter a teammate label.");
      const member = await api("workspace/members", "POST", {
        label: label.value,
        role: select.value,
      });
      label.value = "";
      showKey(
        reveal,
        "Share this workspace key privately. It expires in seven days.",
        member.key,
        "Hide key",
        () => {
          reveal.replaceChildren();
          label.focus();
        },
      );
      const inviteMail = add("a", "Draft invitation email", reveal);
      inviteMail.href =
        "mailto:?subject=ConsentUI%20workspace%20invitation&body=" +
        encodeURIComponent(
          "Open " +
            location.origin +
            " to join the workspace. I will share your seven-day access key separately.",
        );
      await listMembers();
    },
    form,
    "primary",
  );
  await listMembers();

  const details = add("details", "", panel, "ws-recovery");
  add("summary", "Recovery and deletion", details);
  add(
    "p",
    "Prepare a new key before retiring your current one. Activation signs everyone out and revokes passkeys, team access, API keys and invitations.",
    details,
  );
  const recovery = add(
    "input",
    "",
    add("label", "Current recovery key", details),
  );
  recovery.type = "password";
  recovery.autocomplete = "off";
  async function sensitive(path, method, replacement) {
    const raw = recovery.value.trim();
    recovery.value = "";
    if (!/^[a-f0-9]{64}$/.test(raw)) {
      recovery.focus();
      throw Error("Enter the current recovery key.");
    }
    return api(path, method, { recovery: raw, replacement });
  }
  const replacement = add("div", "", details, "ws-key");
  action(
    "Prepare replacement key",
    async () => {
      const { key } = await sensitive("workspace/recovery/prepare", "POST");
      showKey(
        replacement,
        "Save this key before activating it. It expires in five minutes unless activated.",
        key,
        "Hide key",
        () => {
          replacement.replaceChildren();
          recovery.focus();
        },
      );
      add(
        "p",
        "Monitor upload keys remain valid until the next project revision. Re-enter the current recovery key above to activate the replacement.",
        replacement,
      );
      action(
        "Activate saved key",
        async () => {
          if (
            !confirm(
              "Activate the saved key and revoke other workspace logins?",
            )
          )
            return;
          await sensitive("workspace/recovery", "POST", key);
          window.location.reload();
        },
        replacement,
        "danger",
      );
    },
    details,
  );
  feedback(details);
  const remove = add("div", "", details, "ws-delete");
  add(
    "p",
    "Deletion permanently removes projects, history, audits and consent receipts.",
    remove,
  );
  action(
    "Delete workspace",
    async () => {
      if (
        !confirm(
          "Permanently delete this workspace, all projects, history, audits and consent receipts?",
        )
      )
        return;
      await sensitive("workspace", "DELETE");
      window.location.reload();
    },
    remove,
    "danger",
  );
  details.ontoggle = () => {
    if (!details.open) {
      recovery.value = "";
      replacement.replaceChildren();
    }
  };
  return { role };
}
