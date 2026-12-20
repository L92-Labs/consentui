/** Bind a single PostHog client and GA4 property to the same analytics purpose.
 * PostHog replay requires BOTH permissions. Initialize recording disabled.
 */
export function analyticsConsent({ posthog, ga4, onError }) {
    let client;
    let generation = 0;
    let enabled;
    let recording = false;
    let desiredReplay = false;
    function attempt(action) {
        try {
            action();
        }
        catch (error) {
            onError(error);
        }
    }
    function updateRecording() {
        if (!client || recording === desiredReplay)
            return;
        if (desiredReplay)
            client.startSessionRecording();
        else
            client.stopSessionRecording();
        recording = desiredReplay;
    }
    let google;
    return (choice, grants) => {
        const ph = choice.analytics && grants?.posthog !== false;
        const ga = choice.analytics && grants?.ga4 !== false;
        if (ga4 && google !== ga) {
            google = ga;
            Object.assign(window, { ["ga-disable-" + ga4.measurementId]: !ga });
            attempt(ga ? ga4.start : ga4.clear);
        }
        desiredReplay = ph && choice.replay;
        if (enabled === ph) {
            attempt(updateRecording);
            return;
        }
        const token = ++generation;
        enabled = ph;
        if (!enabled) {
            attempt(updateRecording);
            attempt(() => client?.opt_out_capturing());
            return;
        }
        if (posthog) {
            void (async () => {
                if (!client) {
                    const initialize = await posthog();
                    if (token !== generation)
                        return;
                    client = initialize();
                }
                client.opt_in_capturing();
                updateRecording();
            })().catch(onError);
        }
    };
}
