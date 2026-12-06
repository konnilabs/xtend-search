// SearXNG can serialize Brave's relative /go/v1 link as http:///go/v1.
// WHATWG URL parsing repairs that string into a URL with hostname "go".
export function isCloakedResultUrl(value) {
 if (typeof value !== 'string') return false;
 const input = value.trim();
 if (/^(?:https?:\/{0,2})?\/go\/v1\/[^/?#]/i.test(input)) return true;
 try {
  const url = new URL(input);
  return ['http:', 'https:'].includes(url.protocol) && (
   (url.hostname === 'go' && url.pathname.startsWith('/v1/')) ||
   (url.hostname === 'search.brave.com' && url.pathname.startsWith('/go/v1/'))
  );
 } catch {
  return false;
 }
}
