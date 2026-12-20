// Worker: lease a job, run tools/check-matrix.mjs in a child process, record result.
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir, hostname } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { lease, heartbeat, complete, fail } from "./queue.mjs";

const REPO = fileURLToPath(new URL("..", import.meta.url));
export const DEFAULT_MATRIX = join(REPO, "tools", "check-matrix.mjs");

export function runMatrix(spec, { script = DEFAULT_MATRIX, timeoutMs = 20 * 60_000, signal } = {}) {
  return (async () => {
    const dir = await mkdtemp(join(tmpdir(), "cui-qa-"));
    try {
      const input = join(dir, "plan.json");
      const output = join(dir, "report.json");
      await writeFile(input, JSON.stringify(spec), { mode: 0o600 });
      const code = await new Promise((resolve, reject) => {
        // Minimal env: no DB credentials or OTLP headers reach the browser process.
        const env = { PATH: process.env.PATH, HOME: dir, NODE_ENV: "production" };
        for (const k of ["PLAYWRIGHT_BROWSERS_PATH", "TZ"]) if (process.env[k]) env[k] = process.env[k];
        const child = spawn(process.execPath, [script, input, output], { cwd: REPO, env, stdio: ["ignore", "ignore", "pipe"] });
        let stderr = "";
        child.stderr.on("data", (d) => { if (stderr.length < 2000) stderr += d; });
        const kill = () => child.kill("SIGKILL");
        const t = setTimeout(kill, timeoutMs);
        signal?.addEventListener("abort", kill, { once: true });
        child.on("error", reject);
        child.on("close", (c, sig) => {
          clearTimeout(t);
          signal?.removeEventListener("abort", kill);
          if (sig) reject(Error(`matrix killed by ${sig}`));
          else if (c === 0 || c === 2) resolve(c);
          else reject(Error(`matrix exited ${c}: ${stderr.split("\n").find(Boolean) ?? ""}`));
        });
      });
      const report = JSON.parse(await readFile(output, "utf8"));
      return { outcome: code === 0 ? "observed" : "incomplete", report };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  })();
}

export async function workOnce(pool, { owner, log, leaseSeconds = 300, backoffSeconds = 30, run = runMatrix } = {}) {
  const job = await lease(pool, owner, leaseSeconds);
  if (!job) return null;
  const ctx = { job_id: job.id, attempt: job.attempts, origin_host: new URL(job.origin).host };
  log.info("job leased", ctx);
  const ac = new AbortController();
  const beat = setInterval(async () => {
    try {
      if (!(await heartbeat(pool, job, leaseSeconds))) { log.warn("lease lost", ctx); ac.abort(); }
    } catch (e) { log.warn("heartbeat failed", { ...ctx, error: e.message }); }
  }, Math.max(1000, (leaseSeconds * 1000) / 3));
  const started = Date.now();
  try {
    const { outcome, report } = await run(job.spec, { signal: ac.signal });
    const ok = await complete(pool, job, outcome, report);
    log.info(ok ? "job done" : "result discarded: lease lost", { ...ctx, outcome, runs: report?.runs?.length ?? 0, ms: Date.now() - started });
    return { id: job.id, status: ok ? "done" : "lost", outcome };
  } catch (e) {
    const status = await fail(pool, job, e.message, { backoffSeconds });
    log.warn("job failed", { ...ctx, error: e.message, next: status, ms: Date.now() - started });
    return { id: job.id, status };
  } finally {
    clearInterval(beat);
  }
}

export async function workLoop(pool, { log, idleMs = 5000, signal, ...opts } = {}) {
  const owner = opts.owner ?? `${process.env.K_REVISION || hostname()}:${process.pid}`;
  log.info("worker started", { owner });
  while (!signal?.aborted) {
    let r = null;
    try { r = await workOnce(pool, { ...opts, owner, log }); }
    catch (e) { log.error("worker iteration failed", { error: e.message }); }
    if (!r) await new Promise((res) => { const t = setTimeout(res, idleMs); signal?.addEventListener("abort", () => { clearTimeout(t); res(); }, { once: true }); });
    await log.flush();
  }
  log.info("worker stopped", { owner });
  await log.flush();
}
