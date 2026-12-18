const copy = {
    en: [
        "Your privacy",
        "May we use optional cookies and tracking tools?",
        "Accept all",
        "Reject all",
        "Customize",
        "Save choices",
        "Privacy settings",
        "Privacy policy",
        "Analytics — measure visits and feature use",
        "Session replay — record screen activity and interactions",
    ],
    fr: [
        "Votre confidentialité",
        "Acceptez-vous les cookies et traceurs facultatifs ?",
        "Tout accepter",
        "Tout refuser",
        "Personnaliser",
        "Enregistrer",
        "Confidentialité",
        "Politique de confidentialité",
        "Statistiques — mesurer les visites et les usages",
        "Relecture de session — enregistrer l’écran et les interactions",
    ],
};
const lifetime = 180 * 86400000;
const denied = Object.freeze({ analytics: false, replay: false });
/** Mount once per document. The host owns vendor initialization and teardown. */
export function mountConsent(options, container = document.body) {
    const key = options.storageKey ?? "consentui";
    const version = options.policyVersion;
    const lang = options.locale ?? "en";
    const [title, intro, accept, reject, edit, save, settings, policy, stats, replay,] = copy[lang];
    const url = new URL(options.privacyUrl, location.href);
    if (!["https:", "http:"].includes(url.protocol))
        throw new Error("Invalid privacy URL");
    function read() {
        try {
            const data = JSON.parse(localStorage.getItem(key) ?? "null");
            if (data?.version === version &&
                Number.isSafeInteger(data.time) &&
                data.time <= Date.now() &&
                data.time + lifetime > Date.now() &&
                typeof data.analytics === "boolean" &&
                typeof data.replay === "boolean")
                return data;
        }
        catch {
            /* Blocked storage or invalid data starts with no permission. */
        }
        return null;
    }
    const root = document.createElement("div");
    root.className = "consentui";
    root.lang = lang;
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", title);
    const heading = document.createElement("strong");
    heading.textContent = title;
    const info = document.createElement("p");
    info.textContent = intro + " " + options.vendors;
    const link = document.createElement("a");
    link.href = url.href;
    link.textContent = policy;
    const fields = document.createElement("div");
    function checkbox(text) {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        label.append(input, text);
        fields.append(label);
        return input;
    }
    const analyticsInput = checkbox(stats);
    const replayInput = checkbox(replay);
    function button(text, run) {
        const el = document.createElement("button");
        el.type = "button";
        el.textContent = text;
        el.onclick = run;
        return el;
    }
    let current = denied;
    let timer;
    function customize() {
        fields.hidden = false;
        editButton.hidden = true;
        saveButton.hidden = false;
        analyticsInput.focus();
    }
    function open(details = true) {
        analyticsInput.checked = current.analytics;
        replayInput.checked = current.replay;
        fields.hidden = saveButton.hidden = !details;
        editButton.hidden = details;
        launcher.hidden = true;
        if (!dialog.open)
            dialog.show();
    }
    function apply(data) {
        window.clearTimeout(timer);
        current = data
            ? Object.freeze({ analytics: data.analytics, replay: data.replay })
            : denied;
        if (data) {
            // Browser timers have a signed 32-bit millisecond limit.
            function checkExpiry() {
                const remaining = data.time + lifetime - Date.now();
                if (remaining <= 0)
                    apply(null);
                else
                    timer = window.setTimeout(checkExpiry, Math.min(remaining, 2_147_483_647));
            }
            checkExpiry();
            dialog.close();
            launcher.hidden = false;
        }
        else
            open(false);
        options.onChange(current);
    }
    function choose(analytics, replay) {
        const data = { version, time: Date.now(), analytics, replay };
        try {
            localStorage.setItem(key, JSON.stringify(data));
        }
        catch {
            try {
                localStorage.removeItem(key);
            }
            catch {
                /* session only */
            }
        }
        apply(data);
    }
    const actions = document.createElement("div");
    actions.className = "cu-actions";
    const editButton = button(edit, customize);
    const saveButton = button(save, () => choose(analyticsInput.checked, replayInput.checked));
    actions.append(button(reject, () => choose(false, false)), button(accept, () => choose(true, true)), editButton, saveButton);
    const launcher = button(settings, () => open());
    dialog.append(heading, info, link, fields, actions);
    root.append(launcher, dialog);
    container.append(root);
    function sync(event) {
        if (event.key === key || event.key === null)
            apply(read());
    }
    function restore(event) {
        if (event.persisted)
            apply(read());
    }
    window.addEventListener("pageshow", restore);
    window.addEventListener("storage", sync);
    apply(read());
    return {
        open: () => open(),
        getChoice: () => current,
        destroy() {
            window.clearTimeout(timer);
            window.removeEventListener("storage", sync);
            window.removeEventListener("pageshow", restore);
            root.remove();
            options.onChange(denied);
        },
    };
}
/** Start each enabled integration once. Abort pending imports and run cleanup on withdrawal. */
export function integrations(providers) {
    const active = new Map();
    return (choice) => {
        for (const [provider, controller] of active) {
            if (!choice[provider.purpose]) {
                active.delete(provider);
                controller.abort();
            }
        }
        for (const provider of providers) {
            if (choice[provider.purpose] && !active.has(provider)) {
                const controller = new AbortController();
                active.set(provider, controller);
                try {
                    provider.start(controller.signal);
                }
                catch (error) {
                    active.delete(provider);
                    controller.abort();
                    throw error;
                }
            }
        }
    };
}
