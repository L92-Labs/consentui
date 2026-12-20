export function enterprisePanel({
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
}) {
  const details = add("details", "", panel, "ws-enterprise");
  add("summary", "Organization and publishing controls", details);
  const content = add("div", "", details);
  const input = (name, group, type = "text") => {
    const el = add("input", "", add("label", name, group));
    el.type = type;
    el.required = true;
    if (type === "text") el.maxLength = 80;
    return el;
  };
  const select = (name, options, group) => {
    const el = add("select", "", add("label", name, group));
    for (const [value, text] of options) el.add(new Option(text, value));
    return el;
  };
  const row = (list, label, description) => {
    const item = add("li", "", list);
    const info = add("div", "", item);
    add("strong", label, info);
    add("p", description, info);
    return item;
  };
  const projectName = (projects, id) =>
    projects.find((p) => p.id === id)?.config.name || id;
  let publishingProject;
  async function publishing(section, projects, options) {
    const block = section(
      "Project publishing",
      "Review submitted changes before publishing. You can’t approve your own submission.",
    );
    const project = select("Project", options, block);
    if (projects.some((p) => p.id === publishingProject))
      project.value = publishingProject;
    const url = (suffix) => "projects/" + project.value + "/" + suffix;
    const info = add("p", "", block, "ws-notice");
    const modes = add("div", "", block, "ws-actions");
    const drafts = add("div", "", block, "ws-actions");
    const review = add("pre", "", block);
    review.tabIndex = 0;
    review.setAttribute("aria-label", "Submitted notice");
    const approvals = add("div", "", block, "ws-actions");
    let reviewed, approve, inherit;
    function clearReview() {
      reviewed = null;
      review.textContent = "";
      if (approve) approve.hidden = true;
    }
    async function refresh() {
      const id = (publishingProject = project.value);
      clearReview();
      if (inherit) inherit.hidden = true;
      modes.hidden = true;
      info.textContent = "Checking publishing rules…";
      const controls = await api(url("controls"));
      if (id !== project.value) return;
      info.textContent = controls.approvals
        ? "Independent approval required."
        : "Direct publication enabled.";
      if (controls.parent)
        info.append(
          " Inherits from " + projectName(projects, controls.parent) + ".",
        );
      if (inherit) inherit.hidden = !controls.parent;
      modes.hidden = false;
      for (const button of modes.children)
        button.setAttribute(
          "aria-pressed",
          String(button.value === String(controls.approvals)),
        );
    }
    project.onchange = () =>
      refresh().catch((e) => {
        info.textContent = e.message;
      });
    if (role === "owner") {
      for (const [required, label] of [
        [true, "Require approval"],
        [false, "Allow direct publication"],
      ])
        action(
          label,
          async () => {
            await api(url("controls"), "PUT", { approvals: required });
            await refresh();
          },
          modes,
        ).value = String(required);
      const copy = add("form", "", block, "ws-row ws-divider");
      const name = input("Copy name", copy);
      action(
        "Duplicate project",
        async () => {
          await api(url("duplicate"), "POST", { name: name.value });
          await render(true);
          status("Project duplicated.");
        },
        copy,
      );
    }
    if (role !== "viewer") {
      inherit = action(
        "Inherit parent settings as draft",
        async () => {
          const p = projects.find((p) => p.id === project.value);
          await api(url("inherit"), "POST", { revision: p.revision });
          status("Parent settings copied to a new draft.");
        },
        drafts,
      );
      action(
        "Submit saved draft for approval",
        async () => {
          const id = project.value;
          const draft = await api(url("draft"));
          if (id !== project.value) return;
          if (!draft) throw Error("Save a draft first.");
          await api(url("proposal"), "POST", { updated: draft.updated });
          clearReview();
          status("Submitted for review.");
        },
        drafts,
      );
    }
    action(
      "Review submitted notice",
      async () => {
        const id = project.value;
        clearReview();
        const proposal = await api(url("proposal"));
        if (id !== project.value) return;
        review.textContent = proposal
          ? JSON.stringify(JSON.parse(proposal.config), null, 2)
          : "No pending proposal.";
        reviewed = proposal;
        if (approve) approve.hidden = !reviewed;
        review.focus();
      },
      drafts,
    );
    if (role === "owner")
      approve = action(
        "Approve reviewed notice and publish",
        async () => {
          if (!reviewed) throw Error("Review the submitted notice first.");
          await api(url("approve"), "POST", { review_id: reviewed.review_id });
          await render(true);
          status("Approved notice published.");
        },
        approvals,
        "primary",
      );
    await refresh().catch((e) => {
      info.textContent = e.message;
    });
  }

  async function grantsPanel(section, projects, options) {
    const team = section(
      "Permanent team access",
      "Give an account or trusted gateway access until you revoke it.",
    );
    const form = add("form", "", team, "ws-form");
    const kind = select(
      "Identity",
      [
        ["account", "ConsentUI account"],
        ["sso", "Trusted gateway subject"],
      ],
      form,
    );
    const who = input("Account ID or gateway subject", form);
    who.maxLength = 200;
    const name = input("Name", form);
    const access = select(
      "Role",
      [
        ["viewer", "Viewer"],
        ["editor", "Editor"],
      ],
      form,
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
        form.reset();
        await listGrants();
        status("Team access granted.");
      },
      form,
      "primary",
    );

    if (projects.length) {
      const block = section(
        "Project API keys",
        "Select only the permissions this key needs. You can copy it once.",
      );
      const form = add("form", "", block, "ws-form");
      const project = select("Project", options, form);
      const label = input("Key name", form);
      const permissions = add("fieldset", "", form, "ws-scopes");
      add("legend", "Permissions", permissions);
      const checks = [
        ["config:read", "Read history, status and drafts"],
        ["draft:write", "Save or delete drafts"],
        ["proposal", "Submit for review with read and draft permissions"],
        ["receipts:read", "Read consent receipts"],
      ].map(([scope, description]) => {
        const line = add("label", "", permissions);
        const box = add("input", "", line);
        box.type = "checkbox";
        add("code", scope, line);
        add("span", description, line);
        return [scope, box];
      });
      const reveal = add("div", "", block, "ws-key");
      const issue = action(
        "Issue scoped key",
        async () => {
          const scopes = checks
            .filter(([, box]) => box.checked)
            .map(([scope]) => scope);
          if(scopes.includes("proposal") && (!scopes.includes("config:read") || !scopes.includes("draft:write")))throw Error("Select config:read and draft:write to submit proposals.");
          if (!scopes.length) {
            checks[0][1].focus();
            throw Error("Select at least one permission.");
          }
          const lock = (busy) => {
            project.disabled =
              label.disabled =
              permissions.disabled =
              issue.disabled =
                busy;
          };
          lock(true);
          let result;
          try {
            result = await api("workspace/grants", "POST", {
              kind: "api",
              label: label.value,
              project: project.value,
              scopes,
            });
          } catch (error) {
            lock(false);
            throw error;
          }
          showKey(
            reveal,
            "Copy key now",
            result.key,
            "Hide and refresh keys",
            async () => {
              reveal.replaceChildren();
              form.reset();
              lock(false);
              label.focus();
              await listGrants();
            },
          );
          await listGrants();
        },
        form,
        "primary",
      );
    }
    const grants = section(
      "Active access grants",
      "Manage permanent team access and project API keys.",
    );
    const list = add("ul", "", grants, "ws-list");
    async function listGrants() {
      const entries = await api("workspace/grants");
      list.replaceChildren();
      if (!entries.length) add("li", "No active grants.", list);
      for (const grant of entries) {
        const detail =
          grant.kind === "api"
            ? projectName(projects, grant.project) +
              " · " +
              grant.scopes.join(", ")
            : (grant.kind === "sso" ? "Gateway" : "Account") +
              " · " +
              grant.role;
        const item = row(list, grant.label, detail);
        action(
          "Revoke",
          async () => {
            if (!confirm("Revoke access for " + grant.label + "?")) return;
            await api("workspace/grants/" + grant.id, "DELETE");
            await listGrants();
            status("Access revoked.");
          },
          item,
          "danger",
        );
      }
    }
    await listGrants();
  }

  async function organization(section) {
    const org = section(
      "Organization",
      "Link workspaces you own to share their names and IDs. Project access requires a separate grant.",
    );
    const group = await api("workspace/organization");
    add("code", "Organization ID: " + group.organization, org, "ws-id");
    const linked = add("ul", "", org, "ws-list");
    for (const member of group.workspaces) {
      const item = row(linked, member.label, member.workspace);
      action(
        "Unlink workspace",
        async () => {
          if (!confirm("Unlink " + member.label + " from this organization?"))
            return;
          await api("workspace/organization", "DELETE", {
            workspace: member.workspace,
          });
          await render();
          status("Workspace unlinked.");
        },
        item,
        "danger",
      );
    }
    const linkForm = add("form", "", org, "ws-form");
    const workspaceName = input("Workspace label", linkForm);
    const key = input("Workspace recovery key", linkForm, "password");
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
        status("Workspace linked.");
      },
      linkForm,
      "primary",
    );
  }

  function backup(section) {
    const backups = section(
      "Configuration backup",
      "Download published notices as JSON. Drafts, history, receipts, credentials and access rules are excluded.",
    );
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
      "primary",
    );
    add(
      "p",
      "Restore up to 100 projects from a JSON file (2 MiB max). Existing projects stay intact.",
      backups,
      "ws-divider",
    );
    const restore = add("form", "", backups, "ws-row");
    const file = input("Backup file", restore, "file");
    file.accept = ".json";
    action(
      "Restore as new projects",
      async () => {
        let data;
        try {
          data = JSON.parse(await file.files[0].text());
        } catch {
          throw Error("Choose a readable JSON backup file.");
        }
        const result = await api("workspace/restore", "POST", data);
        await render(true);
        status(result.ids.length + " new projects restored.");
      },
      restore,
    );
  }

  function auditTrail(section) {
    const audit = section(
      "Admin audit trail",
      "Inspect the latest 100 change attempts, newest first. Each entry shows the actor, time and HTTP result.",
    );
    const entries = add("ol", "", audit, "ws-list ws-audit");
    entries.tabIndex = 0;
    entries.setAttribute("aria-label", "Latest actions");
    action(
      "Load latest actions",
      async () => {
        const actions = await api("workspace/audit");
        entries.replaceChildren();
        if (!actions.length) add("li", "No actions recorded yet.", entries);
        for (const e of actions) {
          const item = row(
            entries,
            e.action,
            new Date(e.created).toLocaleString() + " · " + e.actor,
          );
          add("code", e.status ?? "pending", item);
        }
        entries.focus();
      },
      audit,
      "primary",
    );
  }

  let active = "";
  let generation = 0;
  async function render(changed = false) {
    const request = ++generation;
    const layout = document.createElement("div");
    layout.className = "ws-layout";
    const menu = add("fieldset", "", layout, "ws-menu");
    add("legend", "Settings", menu, "sr");
    const tools = add("div", "", layout, "ws-tools");
    const section = (title, hint) => {
      const label = add("label", "", menu);
      const option = add("input", "", label);
      option.type = "radio";
      option.name = "workspace-setting";
      option.value = title;
      add("span", title, label);
      const block = add("div", "", tools, "ws-tool");
      add("h3", title, block);
      add("p", hint, block);
      option.onchange = () => {
        active = title;
        for (const child of tools.children) child.hidden = child !== block;
      };
      return block;
    };
    const projects = await api("projects");
    if (changed) await projectsChanged(projects);
    if (switchWorkspace) {
      // Temporary invitations and gateway sessions have no personal workspace.
      const memberships = await api("account/workspaces").catch(() => []);
      if (memberships.length) {
        const block = section(
          "Account workspaces",
          "Share your account ID with a workspace owner to request permanent team access.",
        );
        const identity = add("div", "", block, "ws-actions");
        const id = add("code", memberships[0].id, identity, "ws-id");
        const copyId = action(
          "Copy account ID",
          async () => {
            try {
              await navigator.clipboard.writeText(id.textContent);
              copyId.textContent = "Copied";
            } catch {
              window.getSelection()?.selectAllChildren(id);
              throw Error("Copy the selected account ID manually.");
            }
          },
          identity,
        );
        const line = add("div", "", block, "ws-row");
        const to = select(
          "Workspace",
          memberships.map((w) => [w.id, w.label + " · " + w.role]),
          line,
        );
        to.value = workspace || memberships[0].id;
        action(
          "Switch workspace",
          () => switchWorkspace(to.value === memberships[0].id ? "" : to.value),
          line,
          "primary",
        );
      }
    }
    const options = projects.map(({ id, config }) => [
      id,
      [config.name, config.origin, config.environment || "production"].join(
        " · ",
      ),
    ]);
    if (projects.length) await publishing(section, projects, options);
    if (role === "owner") {
      await grantsPanel(section, projects, options);
      await organization(section);
      backup(section);
      auditTrail(section);
    }

    if (!details.open || request !== generation) return;
    for (const block of tools.children) feedback(block);
    if (!tools.children.length) {
      content.textContent = "No projects available for review.";
      return;
    }
    const optionsList = Array.from(menu.querySelectorAll("input"));
    const selected =
      optionsList.find((item) => item.value === active) || optionsList[0];
    selected.checked = true;
    selected.onchange();
    const restoreFocus = content.contains(document.activeElement);
    content.replaceChildren(layout);
    if (restoreFocus) selected.focus();
  }
  details.ontoggle = () => {
    if (details.open) {
      content.textContent = "Loading settings…";
      render().catch((e) => {
        content.textContent = e.message;
      });
    } else {
      generation++;
      content.replaceChildren();
    }
  };
}
