// Polar sandbox only. Plan lookup never controls enforcement or receipt writes.
export async function billing(env, owner, checkout, origin, fetcher = fetch) {
  const product = env.POLAR_PRODUCT_ID;
  if (!product || !env.POLAR_TOKEN) return { plan: "Beta", configured: false };
  const res = await fetcher(
    "https://sandbox-api.polar.sh/v1/" +
      (checkout ? "checkouts/" : "customers/external/" + owner + "/state"),
    {
      headers: {
        Authorization: "Bearer " + env.POLAR_TOKEN,
        "Content-Type": "application/json",
      },
      method: checkout ? "POST" : "GET",
      body: checkout
        ? JSON.stringify({
            products: [product],
            external_customer_id: owner,
            success_url: origin + "/",
          })
        : undefined,
    },
  );
  if (!checkout && res.status === 404)
    return { plan: "Free", configured: true };
  if (!res.ok) throw Error("Billing unavailable");
  const data = await res.json();
  if (checkout) {
    const url = new URL(data.url);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".polar.sh"))
      throw Error("Unexpected checkout host");
    return { url: url.href };
  }
  return {
    configured: true,
    plan: data.active_subscriptions.some((s) => s.product_id === product)
      ? "Pro sandbox"
      : "Free",
  };
}
