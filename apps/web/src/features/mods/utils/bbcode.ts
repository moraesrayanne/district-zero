// The description of a Workshop page comes as BBCode. It is turned into lines of plain text with
// links, and the screen draws those as React text: no HTML from the Steam is ever rendered.

export type DescriptionPart =
  { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string };

export interface DescriptionLine {
  kind: 'text' | 'bullet' | 'heading' | 'blank';
  parts: DescriptionPart[];
}

// Only the tags the Steam knows are taken out: "[B42]" or "[Build 42]" in the text stay as written.
const TAG =
  /\[(\/?)(b|i|u|s|strike|spoiler|noparse|code|quote|h1|h2|h3|list|olist|url|img|previewimg|video|previewyoutube|hr|table|tr|td|th|p|\*)(?:[= ]([^\]\n]*))?\]/gi;

// What sits between these tags is an image or a video address: it is left out.
const DROPPED = new Set(['img', 'previewimg', 'video', 'previewyoutube']);
const BREAKING = new Set(['list', 'olist', 'quote', 'table', 'tr', 'p']);
const HEADINGS = new Set(['h1', 'h2', 'h3']);
const BARE_URL = /https?:\/\/[^\s<>[\]"]+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?)]+$/;

// Only http and https. Anything else (javascript:, data:, a relative path) stays plain text.
export function safeHref(value: string): string | null {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function linkify(text: string): DescriptionPart[] {
  const parts: DescriptionPart[] = [];
  let last = 0;
  for (const match of text.matchAll(BARE_URL)) {
    const candidate = match[0].replace(TRAILING_PUNCTUATION, '');
    const href = safeHref(candidate);
    if (!href) continue;
    if (match.index > last) parts.push({ kind: 'text', text: text.slice(last, match.index) });
    parts.push({ kind: 'link', text: candidate, href });
    last = match.index + candidate.length;
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
  return parts;
}

function trimLine(line: DescriptionLine): DescriptionLine {
  const parts = line.parts.map((part) => ({ ...part }));
  const first = parts[0];
  if (first?.kind === 'text') first.text = first.text.trimStart();
  const last = parts.at(-1);
  if (last?.kind === 'text') last.text = last.text.trimEnd();
  const kept = parts.filter((part) => part.text !== '');
  return kept.length === 0 ? { kind: 'blank', parts: [] } : { kind: line.kind, parts: kept };
}

export function parseDescription(raw: string): DescriptionLine[] {
  const source = raw.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  const lower = source.toLowerCase();
  const lines: DescriptionLine[] = [];
  let current: DescriptionLine = { kind: 'text', parts: [] };

  function endLine() {
    lines.push(current);
    current = { kind: 'text', parts: [] };
  }
  function breakLine() {
    if (current.parts.length > 0) endLine();
    current.kind = 'text';
  }
  function begin(kind: 'bullet' | 'heading') {
    breakLine();
    current.kind = kind;
  }
  function addText(text: string, href: string | null = null) {
    text.split('\n').forEach((piece, index) => {
      if (index > 0) endLine();
      if (piece === '') return;
      if (href) current.parts.push({ kind: 'link', text: piece, href });
      else current.parts.push(...linkify(piece));
    });
  }

  let position = 0;
  // The tag whose closing tag ends a stretch that is dropped, or a link that is being read.
  let dropping: string | null = null;
  let linkHref: string | null = null;
  // The line break that follows a tag of structure ("[/h1]\n", "[list]\n") is not an empty line.
  let afterBreak = false;

  function textBefore(end: number): string {
    const chunk = source.slice(position, end);
    const text = afterBreak && chunk.startsWith('\n') ? chunk.slice(1) : chunk;
    if (chunk !== '') afterBreak = false;
    return text;
  }

  for (const match of source.matchAll(TAG)) {
    const name = (match[2] ?? '').toLowerCase();
    const value = match[3];
    const closing = match[1] === '/';
    const end = match.index + match[0].length;

    if (dropping) {
      if (closing && name === dropping) {
        dropping = null;
        position = end;
      }
      continue;
    }

    addText(textBefore(match.index), linkHref);
    position = end;

    // An opening tag without its closing one would swallow the rest of the page: it is ignored.
    const hasClose = lower.includes(`[/${name}]`, end);

    if (DROPPED.has(name) && !closing) {
      if (hasClose) dropping = name;
    } else if (name === 'url') {
      if (closing) {
        linkHref = null;
      } else if (hasClose && value) {
        linkHref = safeHref(value);
      } else if (hasClose) {
        // [url]address[/url]: the text is the address.
        const close = lower.indexOf('[/url]', end);
        const address = source.slice(end, close);
        const href = safeHref(address);
        addText(address.trim(), href);
        position = close + '[/url]'.length;
        // The loop still sees the closing tag, which is ignored as a closing tag of nothing.
      }
    } else if (name === '*') {
      begin('bullet');
    } else if (HEADINGS.has(name)) {
      if (closing) {
        breakLine();
        afterBreak = true;
      } else {
        begin('heading');
      }
    } else if (name === 'hr') {
      breakLine();
      endLine();
      afterBreak = true;
    } else if (BREAKING.has(name)) {
      breakLine();
      afterBreak = true;
    } else if ((name === 'td' || name === 'th') && closing) {
      addText(' ');
    }
  }

  if (dropping === null) addText(textBefore(source.length), linkHref);
  if (current.parts.length > 0) endLine();

  // No empty edges, and a run of blank lines counts as one.
  const result: DescriptionLine[] = [];
  for (const line of lines.map(trimLine)) {
    if (line.kind === 'blank' && (result.length === 0 || result.at(-1)?.kind === 'blank')) continue;
    result.push(line);
  }
  if (result.at(-1)?.kind === 'blank') result.pop();
  return result;
}
