import { stashSignInLinkFromUrl } from './lib/sign-in-link';

// Runs once in the browser before the page becomes interactive.
// Take a sign-in link's tokens out of the address bar first, so nothing (analytics later,
// or a shared screen) ever records them. The Supabase client picks them up from session storage.
stashSignInLinkFromUrl();
