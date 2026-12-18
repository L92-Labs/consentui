import { onMount } from "svelte";
import { writable } from "svelte/store";
import { loadConsentUI } from "./loader.js";
export function useConsentUI(project, src) {
  const instance = writable(null), choice = writable(null), error = writable(null);
  let current = null;
  onMount(() => {
    let active = true;
    const change = event => choice.set(event.detail);
    window.addEventListener("consentui:change", change);
    loadConsentUI(project, src).then(value => { if (active) { current = value; instance.set(value); } }, e => { if (active) error.set(e); });
    return () => { active = false; current = null; window.removeEventListener("consentui:change", change); };
  });
  return { instance, choice, error, open: () => current?.open() };
}
