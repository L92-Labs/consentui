export const tagPatterns = {
    ga4: /^G-[A-Z0-9]{4,30}$/,
    gtm: /^GTM-[A-Z0-9]{4,30}$/,
    posthog: /^phc_[A-Za-z0-9_-]{10,150}$/,
    meta: /^[0-9]{5,24}$/,
    clarity: /^[a-z0-9]{4,30}$/,
    plausible: /^pa-[a-zA-Z0-9_-]{3,100}$/,
};
export function validateTags(config) {
    for (const [name, test] of Object.entries(tagPatterns)) {
        const value = config[name];
        if (value && !test.test(value))
            throw Error("Invalid " + name + " ID");
    }
}
function clearCookies(prefix) {
    for (const item of document.cookie.split(";")) {
        const name = item.trim().split("=")[0];
        if (!prefix.test(name))
            continue;
        const parts = location.hostname.split(".");
        for (let i = -1; i < parts.length - 1; i++)
            document.cookie =
                name +
                    "=; Max-Age=0; Path=/" +
                    (i < 0 ? "" : "; Domain=" + parts.slice(i).join("."));
    }
}
// Only deliberately inert scripts are eligible. Normal scripts have already run.
export function activateScripts(choice, root = document) {
    const enabled = [];
    for (const source of root.querySelectorAll('script[type="text/plain"][data-consent]:not([data-cu-loaded])')) {
        const needs = source.dataset.consent.trim().split(/\s+/);
        if (!needs.every((p) => Object.hasOwn(choice, p) && choice[p] === true))
            continue;
        const script = document.createElement("script");
        if (source.dataset.src) {
            let url;
            try {
                url = new URL(source.dataset.src, location.href);
            }
            catch {
                continue;
            }
            if (url.protocol !== "https:" &&
                !(url.origin === location.origin && url.protocol === "http:"))
                continue;
            script.src = url.href;
        }
        else
            script.textContent = source.textContent;
        script.nonce = source.nonce;
        if (source.integrity) {
            script.integrity = source.integrity;
            script.crossOrigin = source.crossOrigin || "anonymous";
        }
        source.dataset.cuLoaded = "true";
        source.after(script);
        enabled.push(needs);
    }
    return enabled;
}
/** Install before other trackers. Reload on withdrawal to unload third-party JavaScript. */
export function consentTags(config = {}, reload = () => location.reload()) {
    validateTags(config);
    const w = window;
    const started = new Set();
    const groups = [];
    const cancelBootstrap = new Map();
    let leaving = false;
    const google = !!(config.ga4 || config.gtm);
    const send = (mode, allowed) => {
        if (!google)
            return;
        w.dataLayer ??= [];
        w.gtag ??= function () {
            w.dataLayer.push(arguments);
        };
        w.gtag("consent", mode, {
            analytics_storage: allowed ? "granted" : "denied",
            ad_storage: "denied",
            ad_user_data: "denied",
            ad_personalization: "denied",
        });
    };
    send("default", false);
    function add(name, needs, src, setup) {
        if (permissions?.[name] === false ||
            started.has(name) ||
            !needs.every((p) => current[p]))
            return;
        started.add(name);
        groups.push(needs);
        setup();
        const script = document.createElement("script");
        script.async = true;
        script.onload = () => cancelBootstrap.delete(name);
        script.src = src;
        script.onerror = () => window.dispatchEvent(new CustomEvent("consentui:tag-error", { detail: name }));
        document.head.append(script);
    }
    let current;
    let previous;
    let permissions;
    return (choice, grants) => {
        previous = permissions;
        permissions = grants;
        if (leaving)
            return;
        current = choice;
        const { ga4, posthog, gtm, meta, clarity, plausible } = config;
        if (ga4)
            Object.assign(window, {
                ["ga-disable-" + ga4]: !choice.analytics || grants?.ga4 === false,
            });
        send("update", choice.analytics &&
            (!ga4 || grants?.ga4 !== false) &&
            (!gtm || grants?.gtm !== false));
        const withdraw = (groups.length > 0 &&
            Object.keys(previous ?? {}).some((k) => previous?.[k] && grants?.[k] === false)) ||
            [...started].some((k) => grants?.[k] === false) ||
            groups.some((group) => group.some((p) => !choice[p]));
        if (withdraw) {
            leaving = true;
            try {
                for (const clear of cancelBootstrap.values())
                    clear();
                cancelBootstrap.clear();
                if (started.has("meta"))
                    w.fbq?.("consent", "revoke");
                if (started.has("clarity"))
                    w.clarity?.("consentv2", {
                        ad_Storage: "denied",
                        analytics_Storage: "denied",
                    });
                if (started.has("posthog")) {
                    w.posthog?.stopSessionRecording?.();
                    if (!choice.analytics || grants?.posthog === false)
                        w.posthog?.opt_out_capturing?.();
                }
                if ((!choice.analytics || grants?.ga4 === false) && ga4)
                    clearCookies(/^(_ga($|_)|_gid$|_gat)/);
                if ((!choice.marketing || grants?.meta === false) && meta)
                    clearCookies(/^_fb[pc]$/);
                if ((!choice.replay || !choice.analytics || grants?.clarity === false) &&
                    clarity)
                    clearCookies(/^_cl(ck|sk)$/);
            }
            finally {
                window.setTimeout(reload, 0);
            }
            return;
        }
        if (ga4)
            add("ga4", ["analytics"], "https://www.googletagmanager.com/gtag/js?id=" + ga4, () => {
                w.gtag("js", new Date());
                w.gtag("config", ga4, {
                    allow_google_signals: false,
                    allow_ad_personalization_signals: false,
                });
            });
        if (gtm)
            add("gtm", config.gtmAnalyticsOnly === true
                ? ["analytics"]
                : ["analytics", "marketing", "replay", "preferences"], "https://www.googletagmanager.com/gtm.js?id=" + gtm, () => w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" }));
        if (meta)
            add("meta", ["marketing"], "https://connect.facebook.net/en_US/fbevents.js", () => {
                const queue = [];
                const fb = Object.assign((...args) => {
                    if (fb.callMethod)
                        fb.callMethod(...args);
                    else
                        queue.push(args);
                }, {
                    queue,
                    loaded: true,
                    version: "2.0",
                    callMethod: undefined,
                });
                cancelBootstrap.set("meta", () => {
                    queue.length = 0;
                });
                w.fbq = w._fbq = fb;
                w.fbq("init", meta);
                w.fbq("track", "PageView");
            });
        if (clarity)
            add("clarity", ["analytics", "replay"], "https://www.clarity.ms/tag/" + clarity, () => {
                const q = [];
                cancelBootstrap.set("clarity", () => {
                    q.length = 0;
                });
                w.clarity = Object.assign((...args) => q.push(args), {
                    q,
                });
                w.clarity("consentv2", {
                    ad_Storage: "denied",
                    analytics_Storage: "granted",
                });
            });
        if (plausible)
            add("plausible", ["analytics"], "https://plausible.io/js/" + plausible + ".js", () => {
                const q = [];
                w.plausible = Object.assign((...args) => q.push(args), {
                    q,
                    o: {},
                });
            });
        if (posthog) {
            const host = config.posthogRegion === "eu" ? "eu" : "us";
            add("posthog", ["analytics"], "https://" + host + "-assets.i.posthog.com/static/array.js", () => {
                const queue = [];
                const method = (name) => (...args) => queue.push([name, ...args]);
                queue.push(["opt_in_capturing"]);
                const stub = Object.assign(queue, {
                    __SV: 1,
                    _i: [
                        [
                            posthog,
                            {
                                api_host: "https://" + host + ".i.posthog.com",
                                disable_session_recording: true,
                                opt_out_capturing_by_default: true,
                            },
                            "posthog",
                        ],
                    ],
                    startSessionRecording: method("startSessionRecording"),
                    stopSessionRecording: method("stopSessionRecording"),
                    opt_out_capturing: method("opt_out_capturing"),
                });
                w.posthog = stub;
                cancelBootstrap.set("posthog", () => {
                    queue.length = 0;
                    stub._i.length = 0;
                });
            });
            if (started.has("posthog") &&
                config.posthogReplay &&
                choice.analytics &&
                choice.replay &&
                !started.has("recording")) {
                started.add("recording");
                groups.push(["analytics", "replay"]);
                w.posthog?.startSessionRecording?.();
            }
        }
        // Purpose-only snippets cannot express individual vendor exclusions.
        // Fail closed if a separate vendor choice disallows the same purpose.
        const safe = { ...choice };
        for (const [id, allowed] of Object.entries(grants ?? {})) {
            if (allowed)
                continue;
            if (id === "meta")
                safe.marketing = false;
            else {
                safe.analytics = false;
                safe.replay = false;
            }
        }
        groups.push(...activateScripts(safe));
    };
}
