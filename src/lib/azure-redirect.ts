import { isAzureSite } from './session-fetch.ts';

// Run before the router reads the initial URL.
// App Service may append its authentication result to the redirect URL.
// The cookie handles authentication. Never copy the fragment into app links.
if (isAzureSite(location) && location.hash.startsWith('#token=')) {
  history.replaceState(history.state, '', location.pathname + location.search);
}
