// The policy version is checked by the public API before calling this function.
// Legacy SDKs send no variant, even during experiments. Keep them in overall totals.
export async function countNotice({ DB, id, revision, config, event, check }) {
  const { noticeEvent, variant, answer } = event;
  check(
    config.reportFunnel === true && ["shown", "answered"].includes(noticeEvent),
  );
  const shown = Number(noticeEvent === "shown");
  if (variant !== undefined) {
    check(config.experiment === true && ["panel", "bar"].includes(variant));
    check(
      shown ? answer === undefined : ["granted", "refused"].includes(answer),
    );
  } else check(answer === undefined);

  const total = DB.prepare(
    `INSERT INTO notice_counts(project,revision,shown,answered)
     SELECT id,revision,?,? FROM projects WHERE id=? AND revision=?
     ON CONFLICT(project) DO UPDATE SET shown=shown+excluded.shown,answered=answered+excluded.answered`,
  ).bind(shown, 1 - shown, id, revision);
  if (!variant) return total.run();
  const layout = DB.prepare(
    `INSERT INTO variant_counts(project,revision,variant,shown,answered,granted,refused)
     SELECT id,revision,?,?,?,?,? FROM projects WHERE id=? AND revision=?
     ON CONFLICT(project,variant) DO UPDATE SET shown=shown+excluded.shown,
       answered=answered+excluded.answered,granted=granted+excluded.granted,refused=refused+excluded.refused`,
  ).bind(
    variant,
    shown,
    1 - shown,
    Number(answer === "granted"),
    Number(answer === "refused"),
    id,
    revision,
  );
  // D1 and local SQLite commit both writes together. A concurrent publish drops both.
  await DB.batch([total, layout]);
}
