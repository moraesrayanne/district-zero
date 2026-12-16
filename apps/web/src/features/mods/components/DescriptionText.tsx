import { Fragment, useMemo, type ReactNode } from 'react';

import { ExternalLinkIcon } from '@/shared/ui/icons';

import { parseDescription, type DescriptionPart } from '../utils/bbcode';

function Parts({ parts }: { parts: readonly DescriptionPart[] }) {
  return parts.map((part, index) => {
    if (part.kind === 'text') return <Fragment key={index}>{part.text}</Fragment>;

    return (
      <a
        key={index}
        href={part.href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="inline rounded-xs break-all text-text underline"
      >
        {part.text}
        <ExternalLinkIcon className="mx-[3px] inline align-baseline" />
        <span className="sr-only">(abre em outra aba)</span>
      </a>
    );
  });
}

// The description of the page as plain text: lines, bullets and links, all drawn as React text.
export function DescriptionText({ raw }: { raw: string }) {
  const lines = useMemo(() => parseDescription(raw), [raw]);
  if (lines.length === 0) {
    return <p className="text-[13px] text-text-muted">Este mod não tem descrição na Workshop.</p>;
  }

  const blocks: ReactNode[] = [];
  let bullets: ReactNode[] = [];
  function flushBullets(key: number) {
    if (bullets.length === 0) return;
    blocks.push(
      <ul key={`list-${key}`} className="list-disc pl-5 marker:text-text-subtle">
        {bullets}
      </ul>,
    );
    bullets = [];
  }

  lines.forEach((line, index) => {
    if (line.kind === 'bullet') {
      bullets.push(
        <li key={index}>
          <Parts parts={line.parts} />
        </li>,
      );
      return;
    }
    flushBullets(index);
    if (line.kind === 'blank') {
      blocks.push(<div key={index} aria-hidden className="h-2.5" />);
      return;
    }
    blocks.push(
      <p
        key={index}
        className={line.kind === 'heading' ? 'pt-1 font-semibold text-text' : undefined}
      >
        <Parts parts={line.parts} />
      </p>,
    );
  });
  flushBullets(lines.length);

  return (
    <div className="text-[13.5px] leading-[1.6] break-words text-text-soft [&_a:hover]:text-text">
      {blocks}
    </div>
  );
}
