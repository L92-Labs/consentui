# Framework recipes

Replace the project ID and service origin in these examples. The callback must start and stop your integrations when consent changes. `connect` fetches the published project configuration; it is browser-only. Import the hosted stylesheet in your page layout:

```html
<link rel="stylesheet" href="https://consentui-beta.loiu92.workers.dev/style.css">
```

## React

```jsx
import { useEffect } from 'react';
export function Consent() {
  useEffect(() => {
    let disposed = false, consent;
    import('https://consentui-beta.loiu92.workers.dev/client.js')
      .then(({ connect }) => connect('00000000-0000-0000-0000-000000000000', choice => {
        if (!disposed) { /* update integrations */ }
      }))
      .then(instance => { if (disposed) instance.destroy(); else consent = instance; })
      .catch(console.error);
    return () => { disposed = true; consent?.destroy(); };
  }, []);
  return null;
}
```

## Next.js

Place the React component above in a file beginning with `'use client';`, and render it from the root layout. Use the stylesheet link in the layout. Its effect runs only in the browser and tears down on unmount.

## Astro

Add this to a layout. Astro's page lifecycle disposes the consent instance before navigation:

```astro
<script>
  let consent;
  let disposed = false;
  document.addEventListener('astro:before-swap', () => { disposed = true; consent?.destroy(); }, { once: true });
  const { connect } = await import('https://consentui-beta.loiu92.workers.dev/client.js');
  const instance = await connect('00000000-0000-0000-0000-000000000000', choice => { if (!disposed) { /* update integrations */ } });
  if (disposed) instance.destroy(); else consent = instance;
</script>
```

## HTML

```html
<script type="module">
  import { connect } from 'https://consentui-beta.loiu92.workers.dev/client.js';
  const consent = await connect('00000000-0000-0000-0000-000000000000', choice => { /* update integrations */ });
  window.addEventListener('pagehide', event => { if (!event.persisted) consent.destroy(); });
</script>
```
