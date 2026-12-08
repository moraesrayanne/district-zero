export const LOG_LINE_MAX_LENGTH = 500;
export const REDACTED = '[oculto]';

// Longer than the final line so a secret near the end is still found, short enough that the
// patterns below never scan a huge line.
const SCAN_LENGTH = 2_000;
const ESC = String.fromCharCode(27);
// CSI sequences (colors, cursor) and the two-character escapes.
const ANSI = new RegExp(`${ESC}(?:\\[[0-9;?]{0,20}[ -/]{0,4}[@-~]|[@-Z\\\\-_])`, 'g');
// eslint-disable-next-line no-control-regex -- removing them is the point
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;
// A key that has one of the words in it, then `=` (or `:`), then the value: quoted or up to the
// next space. The lookbehind makes each key start once, so the search stays linear.
const SECRET_PAIR =
  /(?<![\w.-])([\w.-]*?(?:password|pwd|token|secret)[\w.-]*)(["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s"',;]+)/gi;

// A line of the game log made safe to store and to show: no escape sequences or control
// characters, no value of anything that looks like a password, at most 500 characters.
export function sanitizeLogLine(line: string): string {
  const clean = line
    .replace(ANSI, '')
    .replace(/\t/g, ' ')
    .replace(CONTROL, '')
    .slice(0, SCAN_LENGTH)
    .replace(
      SECRET_PAIR,
      (_all, key: string, separator: string) => `${key}${separator}${REDACTED}`,
    );
  if (clean.length <= LOG_LINE_MAX_LENGTH) return clean;
  return `${clean.slice(0, LOG_LINE_MAX_LENGTH - 3)}...`;
}
