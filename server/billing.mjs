// Consent and receipt delivery never depend on the payment provider.
export async function billing(env, owner, action, origin, fetcher = fetch) {
  const product = env.POLAR_PRODUCT_ID;
  const agency = env.POLAR_AGENCY_PRODUCT_ID;
  if (agency && (!product || !env.POLAR_TOKEN || agency === product))
    throw Error("Invalid Agency billing configuration");
  if (action === "agency" && !agency) throw new Response(null, { status: 503 });
  if (!product || !env.POLAR_TOKEN) {
    if (action) throw new Response(null, { status: 503 });
    return { plan: "Free", configured: false };
  }
  const production = env.POLAR_MODE === "production";
  if (env.POLAR_MODE && !["sandbox", "production"].includes(env.POLAR_MODE))
    throw Error("Unknown billing mode");
  const base = production
    ? "https://api.polar.sh/v1/"
    : "https://sandbox-api.polar.sh/v1/";
  async function request(path, body, optional = false) {
    const res = await fetcher(base + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: "Bearer " + env.POLAR_TOKEN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (optional && res.status === 404) return null;
    if (!res.ok) throw Error("Billing unavailable");
    return res.json();
  }
  if (production) {
    if (
      !env.POLAR_ORGANIZATION_ID ||
      env.PUBLIC_URL !== origin ||
      !origin.startsWith("https://") ||
      new URL(origin).origin !== origin
    )
      throw Error("Missing billing configuration");
    for (const candidate of [product, agency].filter(Boolean)) {
      const p = await request("products/" + encodeURIComponent(candidate));
      if (
        p.organization_id !== env.POLAR_ORGANIZATION_ID ||
        p.id !== candidate ||
        p.is_archived !== false ||
        !p.is_recurring
      )
        throw Error("Invalid subscription product");
    }
  }
  const state = await request(
    "customers/external/" + encodeURIComponent(owner) + "/state",
    undefined,
    true,
  );
  if (
    production &&
    state &&
    (state.organization_id !== env.POLAR_ORGANIZATION_ID ||
      state.external_id !== owner)
  )
    throw Error("Invalid billing account");
  const agencyActive =
    !!agency &&
    state?.active_subscriptions.some((s) => s.product_id === agency);
  const active =
    agencyActive ||
    state?.active_subscriptions.some((s) => s.product_id === product);
  if (!action)
    return {
      configured: true,
      plan: active
        ? (agencyActive ? "Agency" : "Pro") + (production ? "" : " sandbox")
        : "Free",
      agencyAvailable: !!agency,
      portfolio: !agency || !!agencyActive,
      sandbox: !production,
      customer: !!state,
    };
  const portal = action === "portal";
  if (portal ? !state : active) throw new Response(null, { status: 409 });
  const data = portal
    ? await request("customer-sessions/", {
        external_customer_id: owner,
        return_url: origin + "/",
      })
    : await request("checkouts/", {
        products: [action === "agency" ? agency : product],
        external_customer_id: owner,
        success_url: origin + "/",
      });
  const url = new URL(portal ? data.customer_portal_url : data.url);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !(url.hostname === "polar.sh" || url.hostname.endsWith(".polar.sh"))
  )
    throw Error("Unexpected billing host");
  return { url: url.href };
}
