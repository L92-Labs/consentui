import { enterprisePanel } from "./enterprise.js";
export async function governance({ api, run, status, workspace, switchWorkspace }) {
  const root = document.getElementById("governance");
  const panel = document.createElement("section");
  root.replaceChildren(panel);
  const { role } = await api("workspace");
  const add = (tag, text, parent = panel) => {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  };
  const action = (label, handler, parent) => {
    const button = add("button", label, parent);
    button.type = "button";
    button.onclick = run(handler);
  };
  add("h3", "Workspace access");
  add("p", "Your role: " + role);
  enterprisePanel({ api, add, action, role, status, workspace, switchWorkspace, panel });
  if (role !== "owner") return { role };

  const label = add("input", "", add("label", "Teammate label "));
  label.maxLength = 80;
  const select = add("select", "", add("label", "Access level "));
  select.add(new Option("Viewer", "viewer"));
  select.add(new Option("Editor", "editor"));
  const reveal = add("div", "");
  const list = add("ul", "");
  const showSecret = (text, secret) => {
    reveal.replaceChildren();
    const field = add("input", "", add("label", text, reveal));
    field.readOnly = true;
    field.value = secret;
    action("Hide key", () => reveal.replaceChildren(), reveal);
    field.focus();
    field.select();
  };
  async function listMembers() {
    const members = await api("workspace/members");
    list.replaceChildren();
    for (const member of members) {
      const item = add(
        "li",
        member.label +
          " · " +
          member.role +
          " · expires " +
          new Date(member.expires).toLocaleString() +
          " ",
        list,
      );
      action(
        "Revoke access",
        async () => {
          if (!confirm("Revoke access for " + member.label + "?")) return;
          await api("workspace/members/" + member.id, "DELETE");
          reveal.replaceChildren();
          await listMembers();
          status("Access revoked.");
        },
        item,
      );
    }
  }
  action("Create 7-day invitation", async () => {
    if (!label.value.trim()) throw Error("Enter a teammate label.");
    const member = await api("workspace/members", "POST", {
      label: label.value,
      role: select.value,
    });
    label.value = "";
    showSecret(
      "Share this workspace key privately. It expires in seven days. ",
      member.key,
    );
    await listMembers();
  });
  await listMembers();

  const details = add("details", "");
  add("summary", "Recovery and deletion", details);
  const recovery = add(
    "input",
    "",
    add("label", "Current recovery key ", details),
  );
  recovery.type = "password";
  recovery.autocomplete = "off";
  async function sensitive(path, method, replacement) {
    const raw = recovery.value.trim();
    recovery.value = "";
    if (!/^[a-f0-9]{64}$/.test(raw))
      throw Error("Enter the current recovery key.");
    return api(path, method, { recovery: raw, replacement });
  }
  action(
    "Prepare replacement key",
    async () => {
      const { key } = await sensitive("workspace/recovery/prepare", "POST");
      showSecret(
        "Save this replacement before activating it. It expires in five minutes unless activated. ",
        key,
      );
      add(
        "p",
        "Activation signs everyone out and revokes every passkey and team invitation. Monitor upload keys remain valid until the next project revision. Re-enter the current recovery key to continue.",
        reveal,
      );
      action(
        "Activate saved key",
        async () => {
          if (!confirm("Activate the saved key and revoke other workspace logins?"))
            return;
          await sensitive("workspace/recovery", "POST", key);
          window.location.reload();
        },
        reveal,
      );
    },
    details,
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
    details,
  );
  return { role };
}
