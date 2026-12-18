import { onMounted, onUnmounted, shallowRef } from "vue";
import { loadConsentUI } from "./loader.js";
export function useConsentUI(project, src) {
  const instance = shallowRef(null), choice = shallowRef(null), error = shallowRef(null);
  let active = true;
  const change = event => { choice.value = event.detail; };
  onMounted(() => { window.addEventListener("consentui:change", change); loadConsentUI(project, src).then(value => { if (active) instance.value = value; }, e => { if (active) error.value = e; }); });
  onUnmounted(() => { active = false; window.removeEventListener("consentui:change", change); });
  return { instance, choice, error, open: () => instance.value?.open() };
}
