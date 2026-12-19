export interface UserAgentDescription {
  browser: string;
  os: string;
}

export const UNKNOWN_LABEL = 'Outro';

// Order matters: Edge and the Chrome of iOS also say "Chrome" or "Safari", and Chrome also says
// "Safari". Opera and the like are not recognised on purpose: they show as "Outro".
const BROWSERS: readonly [RegExp, string][] = [
  [/\b(?:Edg|EdgA|EdgiOS)\//, 'Edge'],
  [/\b(?:OPR|Opera|OPiOS|Vivaldi|SamsungBrowser|YaBrowser|UCBrowser)\b/, UNKNOWN_LABEL],
  [/\b(?:Firefox|FxiOS)\//, 'Firefox'],
  [/\b(?:Chrome|CriOS|Chromium)\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
];

// Android says "Linux" and iOS says "Mac OS X", so they come first.
const SYSTEMS: readonly [RegExp, string][] = [
  [/\bAndroid\b/, 'Android'],
  [/\b(?:iPhone|iPad|iPod)\b/, 'iOS'],
  [/\bWindows\b/, 'Windows'],
  [/\bMacintosh\b|\bMac OS X\b/, 'macOS'],
  [/\bLinux\b|\bX11\b|\bCrOS\b/, 'Linux'],
];

const first = (rules: readonly [RegExp, string][], text: string) =>
  rules.find(([pattern]) => pattern.test(text))?.[1] ?? UNKNOWN_LABEL;

// A plain description of a browser for the list of sessions, so the person recognises their own.
export function describeUserAgent(userAgent: string | null | undefined): UserAgentDescription {
  if (!userAgent) return { browser: UNKNOWN_LABEL, os: UNKNOWN_LABEL };
  return { browser: first(BROWSERS, userAgent), os: first(SYSTEMS, userAgent) };
}
