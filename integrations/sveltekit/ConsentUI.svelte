<script>
  import { useConsentUI } from "@consentui/svelte";
  export let project;
  export let src = undefined;
  export let label = "Privacy settings";
  const { instance, error, open } = useConsentUI(project, src);
</script>

{#if $error}
  <span role="status">Privacy settings unavailable</span>
{:else}
  <button type="button" disabled={!$instance} on:click={open}>{label}</button>
{/if}
