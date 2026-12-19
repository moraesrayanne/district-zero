export const LOG_LINE_MAX_LENGTH = 500;
// The live log keeps more of a line: a Lua error often passes 500 characters and is useless cut.
export const LIVE_LOG_LINE_MAX_LENGTH = 2_000;
export const REDACTED = '[oculto]';

// Longer than the final line so a secret near the end is still found, short enough that the
// patterns below never scan a huge line.
const SCAN_LENGTH = 2_000;
const LIVE_SCAN_LENGTH = LIVE_LOG_LINE_MAX_LENGTH + 500;
const ESC = String.fromCharCode(27);
// CSI sequences (colors, cursor) and the two-character escapes.
const ANSI = new RegExp(`${ESC}(?:\\[[0-9;?]{0,20}[ -/]{0,4}[@-~]|[@-Z\\\\-_])`, 'g');
// eslint-disable-next-line no-control-regex -- removing them is the point
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;
// A key that has one of the words in it, then `=` (or `:`), then the value: quoted or up to the
// next space. The lookbehind makes each key start once, so the search stays linear.
const SECRET_PAIR =
  /(?<![\w.-])([\w.-]*?(?:password|pwd|token|secret)[\w.-]*)(["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s"',;]+)/gi;

const OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
// Four numbers of 0 to 255 with dots, not part of a longer number (so 42.13.1 and 1.2.3.4.5 stay),
// and the port that goes with it.
const IPV4 = new RegExp(
  `(?<![\\d.])(?:${OCTET}\\.){3}${OCTET}(?!\\d|\\.\\d)(?::\\d{1,5}(?!\\d))?`,
  'g',
);
const HEX = '[0-9a-f]{1,4}';
// Only forms that cannot be a clock: eight groups, or a `::` somewhere. 20:14:01 has neither.
const IPV6 = new RegExp(
  `(?<![\\w:])(?:(?:${HEX}:){7}${HEX}|(?:${HEX}:){1,7}:(?:${HEX}(?::${HEX}){0,6})?|::${HEX}(?::${HEX}){0,6})(?![\\w:]|\\.\\d)`,
  'gi',
);
// A SteamID64: 17 digits that begin with the identifier of an individual account.
const STEAM_ID = /(?<!\d)7656119\d{10}(?!\d)/g;

function strip(line: string, scanLength: number): string {
  return line
    .replace(ANSI, '')
    .replace(/\t/g, ' ')
    .replace(CONTROL, '')
    .slice(0, scanLength)
    .replace(
      SECRET_PAIR,
      (_all, key: string, separator: string) => `${key}${separator}${REDACTED}`,
    );
}

function cut(clean: string, maxLength: number): string {
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 3)}...`;
}

// A line of the game log made safe to store and to show: no escape sequences or control
// characters, no value of anything that looks like a password, at most 500 characters.
export function sanitizeLogLine(line: string): string {
  return cut(strip(line, SCAN_LENGTH), LOG_LINE_MAX_LENGTH);
}

// The same for the live log, which also leaves the server: it hides IP addresses (with their port)
// and SteamIDs too, and keeps up to 2,000 characters. Names of players stay: the log is read by
// whoever administers the server. In doubt it hides, so a rare false match is accepted.
export function sanitizeLiveLogLine(line: string): string {
  const clean = strip(line, LIVE_SCAN_LENGTH)
    .replace(IPV6, REDACTED)
    .replace(IPV4, REDACTED)
    .replace(STEAM_ID, REDACTED);
  return cut(clean, LIVE_LOG_LINE_MAX_LENGTH);
}
