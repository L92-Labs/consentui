// Public source metadata only. Never send project data or owner credentials.
export async function bulletins(root) {
  if (root.dataset.loaded) return;
  root.dataset.loaded = "yes";
  try {
    const response = await fetch("/api/bulletins", {
      credentials: "omit",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw Error();
    const reports = await response.json();
    const items = reports
      .flatMap((report) =>
        (report.data || []).map((item) => ({ ...item, source: report.name })),
      )
      .sort((a, b) => b.date - a.date);
    if (!items.length) {
      delete root.dataset.loaded;
      return;
    }
    const versions = items.map((item) => item.href);
    let read = [];
    try {
      read = JSON.parse(localStorage.getItem("cu-bulletins") || "[]");
    } catch {}
    const unseen = items.filter(
      (item) => !Array.isArray(read) || !read.includes(item.href),
    ).length;
    const title = document.createElement("summary"),
      note = document.createElement("p"),
      list = document.createElement("ul");
    title.textContent =
      "Privacy regulator news" + (unseen ? " · " + unseen + " unread" : "");
    const stale = reports.filter(
      (r) =>
        !r.updated ||
        r.updated < r.attempted ||
        Date.now() - r.updated > 24 * 3600000,
    );
    note.textContent =
      "Official announcements for review. No automatic policy changes." +
      (stale.length
        ? " Refresh overdue or unavailable for " +
          stale.map((r) => r.name).join(", ") +
          "."
        : "");
    for (const item of items) {
      const row = document.createElement("li"),
        a = document.createElement("a");
      a.href = item.href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = item.title;
      row.append(
        new Date(item.date).toLocaleDateString() + " · " + item.source + " · ",
        a,
      );
      list.append(row);
    }
    const mark = document.createElement("button");
    mark.textContent = "Mark all read";
    mark.type = "button";
    mark.hidden = !unseen;
    mark.onclick = () => {
      try {
        localStorage.setItem("cu-bulletins", JSON.stringify(versions));
      } catch {}
      title.textContent = "Privacy regulator news";
      mark.hidden = true;
    };
    root.replaceChildren(title, note, mark, list);
    root.hidden = false;
  } catch {
    delete root.dataset.loaded;
  }
}
