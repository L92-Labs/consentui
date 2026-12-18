export function enterprisePanel({
  api,
  add,
  action,
  role,
  status,
  workspace,
  switchWorkspace,
  panel,
}) {
  const details = add("details", "", panel);
  add("summary", "Organization and publishing controls", details);
  const content = add("div", "", details);
  const input = (name, group, type = "text") => {
    const el = add("input", "", add("label", name + " ", group));
    el.type = type;
    return el;
  };
  const select = (name, options, group) => {
    const el = add("select", "", add("label", name + " ", group));
    for (const [value, text] of options) el.add(new Option(text, value));
    return el;
  };
  const section = (title) => {
    const block = add("fieldset", "", content);
    add("legend", title, block);
    return block;
  };
  const display = (block, text) => {
    block.textContent = text;
  };
  async function render() {
    content.replaceChildren();
    if (switchWorkspace) {
      // Temporary invitations and gateway sessions have no personal workspace.
      const memberships = await api("account/workspaces").catch(() => []);
      if (memberships.length) {
        const block = section("Account workspaces");
        add("p", "Account ID for team access: " + memberships[0].id, block);
        const to = select(
          "Workspace",
          memberships.map((w) => [w.id, w.label + " · " + w.role]),
          block,
        );
        to.value = workspace || memberships[0].id;
        action(
          "Switch workspace",
          () => switchWorkspace(to.value === memberships[0].id ? "" : to.value),
          block,
        );
      }
    }
    const projects = await api("projects");
    if (projects.length) {
      const block = section("Project publishing");
      const project = select(
        "Project",
        projects.map((p) => [p.id, p.config.name]),
        block,
      );
      const url = (suffix) => "projects/" + project.value + "/" + suffix;
      const info = add("p", "", block),
        review = add("pre", "", block);
      let reviewed;
      async function refresh() {
        reviewed = null;
        review.textContent = "";
        const controls = await api(url("controls"));
        display(
          info,
          controls.approvals
            ? "Independent approval required."
            : "Direct publication enabled.",
        );
        if (controls.parent)
          info.append(" Inherits from " + controls.parent + ".");
      }
      project.onchange = () => refresh().catch((e) => status(e.message));
      await refresh();
      if (role === "owner") {
        for (const [approvals, label] of [
          [true, "Require approval"],
          [false, "Allow direct publication"],
        ])
          action(
            label,
            async () => {
              await api(url("controls"), "PUT", { approvals });
              await refresh();
            },
            block,
          );
        const name = input("Copy name", block);
        action(
          "Duplicate project",
          async () => {
            await api(url("duplicate"), "POST", { name: name.value });
            await render();
            status("Project duplicated.");
          },
          block,
        );
      }
      if (role !== "viewer") {
        action(
          "Inherit parent settings as draft",
          async () => {
            const p = projects.find((p) => p.id === project.value);
            await api(url("inherit"), "POST", { revision: p.revision });
            status("Parent settings copied to a new draft.");
          },
          block,
        );
        action(
          "Submit saved draft for approval",
          async () => {
            const draft = await api(url("draft"));
            if (!draft) throw Error("Save a draft first.");
            await api(url("proposal"), "POST", { updated: draft.updated });
            status("Submitted for review.");
          },
          block,
        );
      }
      action(
        "Review submitted notice",
        async () => {
          const id = project.value,
            proposal = await api(url("proposal"));
          if (id !== project.value) return;
          reviewed = proposal;
          display(
            review,
            proposal
              ? JSON.stringify(JSON.parse(proposal.config), null, 2)
              : "No pending proposal.",
          );
        },
        block,
      );
      if (role === "owner")
        action(
          "Approve reviewed notice and publish",
          async () => {
            if (!reviewed) throw Error("Review the submitted notice first.");
            await api(url("approve"), "POST", {
              review_id: reviewed.review_id,
            });
            await refresh();
            status("Approved notice published.");
          },
          block,
        );
    }
    if (role !== "owner") return;
    const team = section("Permanent team access");
    const kind = select(
      "Identity",
      [
        ["account", "ConsentUI account"],
        ["sso", "Trusted gateway subject"],
      ],
      team,
    );
    const who = input("Account ID or gateway subject", team),
      name = input("Name", team);
    const access = select(
      "Role",
      [
        ["viewer", "Viewer"],
        ["editor", "Editor"],
      ],
      team,
    );
    action(
      "Grant team access",
      async () => {
        await api("workspace/grants", "POST", {
          kind: kind.value,
          principal: who.value.trim(),
          label: name.value,
          role: access.value,
        });
        await render();
        status("Team access granted.");
      },
      team,
    );
    if (projects.length) {
      const block = section("Project API keys");
      const project = select(
          "Project",
          projects.map((p) => [p.id, p.config.name]),
          block,
        ),
        label = input("Key name", block);
      const checks = ["config:read", "draft:write", "receipts:read"].map(
        (scope) => [scope, input(scope, block, "checkbox")],
      );
      const reveal = add("div", "", block);
      action(
        "Issue scoped key",
        async () => {
          const result = await api("workspace/grants", "POST", {
            kind: "api",
            label: label.value,
            project: project.value,
            scopes: checks
              .filter(([, el]) => el.checked)
              .map(([scope]) => scope),
          });
          reveal.replaceChildren();
          const field = input("Copy key now", reveal);
          field.readOnly = true;
          field.value = result.key;
          field.select();
          action("Hide and refresh keys", render, reveal);
        },
        block,
      );
    }
    const grants = await api("workspace/grants");
    if (grants.length) {
      const block = section("Active access grants");
      for (const grant of grants) {
        const row = add(
          "p",
          grant.label +
            " · " +
            (grant.kind === "api" ? grant.scopes.join(", ") : grant.role) +
            " ",
          block,
        );
        action(
          "Revoke",
          async () => {
            await api("workspace/grants/" + grant.id, "DELETE");
            await render();
          },
          row,
        );
      }
    }
    const org = section("Organization");
    const group = await api("workspace/organization");
    add("p", "Organization " + group.organization, org);
    for (const member of group.workspaces) {
      const row = add("p", member.label + " · " + member.workspace + " ", org);
      action(
        "Unlink workspace",
        async () => {
          await api("workspace/organization", "DELETE", {
            workspace: member.workspace,
          });
          await render();
        },
        row,
      );
    }
    const workspaceName = input("Workspace label", org);
    const key = input("Workspace recovery key", org, "password");
    key.autocomplete = "off";
    action(
      "Link owned workspace",
      async () => {
        const recovery = key.value.trim();
        key.value = "";
        await api("workspace/organization", "POST", {
          recovery,
          label: workspaceName.value,
        });
        await render();
      },
      org,
    );
    const backups = section("Configuration backup");
    action(
      "Download workspace configuration",
      async () => {
        const blob = new Blob(
          [JSON.stringify(await api("workspace/backup"), null, 2)],
          { type: "application/json" },
        );
        const link = document.createElement("a");
        link.download = "consentui-workspace.json";
        link.href = URL.createObjectURL(blob);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      },
      backups,
    );
    const file = input("Backup file", backups, "file");
    file.accept = ".json";
    action(
      "Restore as new projects",
      async () => {
        if (!file.files[0]) throw Error("Select a backup file.");
        const data = JSON.parse(await file.files[0].text());
        const result = await api("workspace/restore", "POST", data);
        await render();
        status(result.ids.length + " new projects restored.");
      },
      backups,
    );
    const audit = section("Admin audit trail");
    const entries = add("ol", "", audit);
    action(
      "Load latest actions",
      async () => {
        entries.replaceChildren();
        for (const e of await api("workspace/audit"))
          add(
            "li",
            new Date(e.created).toLocaleString() +
              " · " +
              e.actor +
              " · " +
              e.action +
              " · " +
              (e.status ?? "pending"),
            entries,
          );
      },
      audit,
    );
  }
  details.ontoggle = () => {
    if (details.open) render().catch((e) => status(e.message));
    else content.replaceChildren();
  };
}
