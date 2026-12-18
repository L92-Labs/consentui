export function versions({ api, run, status, read, load, current }) {
  const $ = (id) => document.getElementById(id);
  let updated = null;
  const base = () => "projects/" + current().id;
  function restore(project, c) {
    if (
      current() !== project ||
      !confirm("Replace the editor contents? This will not publish anything.")
    )
      return;
    load(c);
    status("Loaded in the editor. Review and preview before publishing.", "ok");
    return true;
  }
  $("loadDraft").onclick = run(async () => {
    const project = current(),
      draft = await api(base() + "/draft");
    if (project !== current()) return;
    if (!draft) throw Error("No saved draft.");
    if (
      draft.revision !== project.revision &&
      !confirm(
        "This draft is based on an older revision. Load it for comparison?",
      )
    )
      return;
    if (!restore(project, draft.config)) return;
    updated = draft.updated;
  });
  $("saveDraft").onclick = run(async () => {
    const project = current();
    const result = await api(base() + "/draft", "PUT", {
      revision: project.revision,
      updated,
      config: read(),
    });
    if (project !== current()) return;
    updated = result.updated;
    status("Draft saved. The published notice is unchanged.", "ok");
  });
  $("dropDraft").onclick = run(async () => {
    if (!updated) throw Error("Load a draft first.");
    if (!confirm("Permanently delete this saved draft?")) return;
    const project = current();
    await api(base() + "/draft", "DELETE", {
      revision: project.revision,
      updated,
    });
    if (current() === project) {
      updated = null;
      status("Draft discarded.", "ok");
    }
  });
  $("restore").onclick = run(async () => {
    const project = current(),
      rows = await api(base() + "/history");
    if (current() !== project) return;
    if (!rows.length) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = "No previous versions yet.";
      return $("versionsList").replaceChildren(empty);
    }
    $("versionsList").replaceChildren(
      ...rows.map((row) => {
        const config =
          typeof row.config === "string" ? JSON.parse(row.config) : row.config;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "version";
        const rev = document.createElement("b");
        rev.className = "num";
        rev.textContent = "v" + row.revision;
        const text = document.createElement("span");
        text.textContent = config.name + " · " + config.origin;
        const action = document.createElement("span");
        action.className = "version-go";
        action.textContent = "Load";
        button.append(rev, text, action);
        button.setAttribute(
          "aria-label",
          "Load v" + row.revision + " · " + config.name + " · " + config.origin,
        );
        button.onclick = () => restore(project, config);
        return button;
      }),
    );
  });
  return () => {
    updated = null;
    $("versionsList").replaceChildren();
  };
}
