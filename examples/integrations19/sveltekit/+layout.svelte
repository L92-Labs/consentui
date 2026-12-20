<script>
  import ConsentUI from "$lib/ConsentUI.svelte";
  let { children } = $props();
</script>

<ConsentUI project="YOUR_PROJECT_UUID" label="Privacy settings" />
{@render children()}
