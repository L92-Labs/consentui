// Dedicated host only. Never forward publisher cookies or authorization.
const UPSTREAM = "https://consentui-beta.loiu92.workers.dev";
export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    const api = /^\/api\/public\/[a-f0-9-]{36}$/.test(pathname);
    if (
      !api &&
      !/^\/(?:consent\.js|center\.js|client\.js|style\.css|index\.js|tags\.js)$/.test(
        pathname,
      )
    )
      return new Response("Not found", { status: 404 });
    if (
      !(api ? ["GET", "POST", "OPTIONS"] : ["GET", "HEAD"]).includes(
        request.method,
      )
    )
      return new Response(null, { status: 405 });
    const headers = new Headers();
    for (const name of [
      "Origin",
      "Content-Type",
      "Sec-GPC",
      "Access-Control-Request-Method",
      "Access-Control-Request-Headers",
    ])
      if (request.headers.has(name))
        headers.set(name, request.headers.get(name));
    return fetch(
      new Request(new URL(pathname, UPSTREAM), {
        method: request.method,
        headers,
        body: request.body,
        redirect: "error",
        ...(request.body ? { duplex: "half" } : {}),
      }),
    );
  },
};
