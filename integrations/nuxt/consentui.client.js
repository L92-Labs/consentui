// Copy into the Nuxt plugins directory. This shares one instance across routes.
import { defineNuxtPlugin, useRuntimeConfig } from "#app";
import { loadConsentUI } from "@consentui/nuxt/loader";

export default defineNuxtPlugin(() => {
  const { consentuiProject, consentuiSrc } = useRuntimeConfig().public;
  const ready = loadConsentUI(consentuiProject, consentuiSrc || undefined);
  ready.catch(() =>
    console.error("ConsentUI unavailable. Optional tags remain off."),
  );
  return { provide: { consentui: ready } };
});
