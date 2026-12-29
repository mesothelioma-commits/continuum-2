// A safe start (UX05-80, INT-13): the standard look, no picture views, and Home instead of the last story, until it is
// ended. Nothing chosen is taken away or even read, and the story, the branch and the draft are what they were.
export const SAFE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('safe');
/** Pages gone to from here stay in it. */
export const within = (url: string) => (SAFE && !url.includes('?') ? `${url}?safe` : url);
export const startSafe = () => { location.assign(`${location.pathname}?safe`); };
export const endSafe = () => { location.assign(location.pathname); };
