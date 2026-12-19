// The hosts that the previews of the Workshop come from. It is the source of the `img-src` of the
// CSP of the Caddy: an image from any other host never reaches the page (the preview becomes null),
// so the CSP and the data cannot disagree. Confirm the list against the real recordings.
export const PREVIEW_HOSTS = [
  'images.steamusercontent.com',
  'steamuserimages-a.akamaihd.net',
  'cdn.akamai.steamstatic.com',
  'shared.akamai.steamstatic.com',
  'cdn.cloudflare.steamstatic.com',
] as const;

export function safePreviewUrl(value: string | undefined): string | null {
  if (!value) return null;
  const url = URL.parse(value);
  if (url?.protocol !== 'https:') return null;
  return (PREVIEW_HOSTS as readonly string[]).includes(url.hostname) ? url.href : null;
}
