// Server-only notification. A receipt never authorizes tracking a visitor.
export async function forwardReceipt(
  { origin, project, token, receipt, webhook },
  fetcher = fetch,
) {
  const api = new URL(origin);
  const target = new URL(webhook);
  if (
    [api, target].some(
      (url) => url.protocol !== "https:" || url.username || url.password,
    ) ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(project) ||
    !token ||
    typeof receipt?.payload !== "string" ||
    typeof receipt.signature !== "string"
  )
    throw new Error("Invalid forwarding configuration or receipt");
  const request = async (url, options) => {
    const response = await fetcher(url, {
      ...options,
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok)
      throw new Error("Delivery pipeline returned HTTP " + response.status);
    return response;
  };
  const response = await request(
    new URL("/api/projects/" + project + "/receipts", api),
    {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
    },
  );
  const row = (await response.json()).find(
    (r) =>
      r.valid === true &&
      r.payload === receipt.payload &&
      r.signature === receipt.signature,
  );
  if (!row || !Number.isSafeInteger(row.seq))
    throw new Error("Receipt unavailable or invalid");
  const {
    project: site,
    revision,
    created,
    outcome,
    withdrew,
  } = JSON.parse(row.payload);
  const age = Date.now() - created;
  if (
    site !== project ||
    !Number.isSafeInteger(created) ||
    age < 0 ||
    age > 300000
  )
    throw new Error("Receipt expired or mismatched");
  await request(target, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": project + "-" + row.seq,
    },
    body: JSON.stringify({
      project,
      revision,
      created,
      outcome,
      withdrew: withdrew === true,
    }),
  });
}
