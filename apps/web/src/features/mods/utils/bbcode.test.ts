import { describe, expect, it } from 'vitest';

import { parseDescription, safeHref, type DescriptionLine } from './bbcode';

function plain(lines: DescriptionLine[]): string[] {
  return lines.map((line) => {
    const text = line.parts.map((part) => part.text).join('');
    if (line.kind === 'bullet') return `* ${text}`;
    if (line.kind === 'heading') return `# ${text}`;
    return text;
  });
}

describe('parseDescription', () => {
  it('takes the tags out and keeps the text and the line breaks', () => {
    const lines = parseDescription(
      '[h1]Title[/h1]\r\nSome [b]bold[/b] and [i]italic[/i] text.\r\n\r\nEnd',
    );

    expect(plain(lines)).toEqual(['# Title', 'Some bold and italic text.', '', 'End']);
  });

  it('turns list items into bullets', () => {
    const lines = parseDescription('[list]\n[*]One\n[*]Two\n[/list]\nAfter');

    expect(plain(lines)).toEqual(['* One', '* Two', 'After']);
  });

  it('makes a link of [url=...] and of [url]...[/url], keeping the text', () => {
    const [first, second] = parseDescription(
      'See [url=https://example.com/a]the guide[/url]\n[url]https://example.com/b[/url]',
    );

    expect(first?.parts).toEqual([
      { kind: 'text', text: 'See ' },
      { kind: 'link', text: 'the guide', href: 'https://example.com/a' },
    ]);
    expect(second?.parts).toEqual([
      { kind: 'link', text: 'https://example.com/b', href: 'https://example.com/b' },
    ]);
  });

  it('makes a link of a bare address, without the punctuation that ends the sentence', () => {
    const [line] = parseDescription('Read https://example.com/more.');

    expect(line?.parts).toEqual([
      { kind: 'text', text: 'Read ' },
      { kind: 'link', text: 'https://example.com/more', href: 'https://example.com/more' },
      { kind: 'text', text: '.' },
    ]);
  });

  it('keeps as plain text a link that is not http or https', () => {
    const [line] = parseDescription('[url=javascript:alert(1)]click[/url] and javascript:alert(2)');

    expect(line?.parts.every((part) => part.kind === 'text')).toBe(true);
    expect(plain([line as DescriptionLine])).toEqual(['click and javascript:alert(2)']);
  });

  it('leaves images and videos out', () => {
    const lines = parseDescription(
      'Before\n[img]https://example.com/a.png[/img]\n[previewyoutube=abc;full][/previewyoutube]\nAfter',
    );

    expect(plain(lines).join('\n')).not.toContain('example.com');
    expect(plain(lines)).toContain('Before');
    expect(plain(lines)).toContain('After');
  });

  it('does not let a tag that never closes swallow the rest', () => {
    const lines = parseDescription('[img]banner\nStill here [url=https://example.com]x');

    expect(plain(lines).join('\n')).toContain('Still here');
    expect(lines.flatMap((line) => line.parts).some((part) => part.kind === 'link')).toBe(false);
  });

  it('keeps as written the brackets that are not a tag of the Steam, and any HTML as text', () => {
    const lines = parseDescription('For [B42] and [Build 42] <b>not bold</b> <script>x()</script>');

    expect(plain(lines)).toEqual(['For [B42] and [Build 42] <b>not bold</b> <script>x()</script>']);
  });

  it('drops the empty edges and joins runs of blank lines', () => {
    const lines = parseDescription('\n\n[hr]\nOne\n\n\n\nTwo\n\n');

    expect(plain(lines)).toEqual(['One', '', 'Two']);
  });

  it('gives no lines for an empty description', () => {
    expect(parseDescription('  \r\n ')).toEqual([]);
  });
});

describe('safeHref', () => {
  it.each(['https://example.com/a', 'http://example.com'])('accepts %s', (value) => {
    expect(safeHref(value)).not.toBeNull();
  });

  it.each(['javascript:alert(1)', 'data:text/html,x', '/relative', 'not a url', ''])(
    'refuses %s',
    (value) => {
      expect(safeHref(value)).toBeNull();
    },
  );
});
