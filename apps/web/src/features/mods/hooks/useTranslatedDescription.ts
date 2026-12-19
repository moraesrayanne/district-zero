import { useEffect, useMemo, useState } from 'react';

import { parseDescription, type DescriptionLine } from '../utils/bbcode';
import {
  MIN_CONFIDENCE,
  TARGET_LANGUAGE,
  getEngine,
  hasTranslatableText,
  isPortuguese,
  isReadableSample,
  sampleOf,
  translateLines,
} from '../utils/translate';

export type TranslationStatus = 'loading' | 'translated' | 'original';

interface Outcome {
  status: Exclude<TranslationStatus, 'loading'>;
  translated?: DescriptionLine[];
  sourceLanguage?: string;
}

const ORIGINAL: Outcome = { status: 'original' };

// Kept while the page stays open, so the same mod opens again without translating again.
const done = new Map<string, Outcome>();

export function resetTranslationCache() {
  done.clear();
}

async function translate(lines: readonly DescriptionLine[], signal: AbortSignal): Promise<Outcome> {
  const engine = getEngine();
  const sample = sampleOf(lines);
  if (!engine || !hasTranslatableText(lines) || !isReadableSample(sample)) return ORIGINAL;

  const detector = await engine.detector.create();
  const [guess] = await detector.detect(sample, { signal });
  const language = guess?.detectedLanguage;
  if (!language || language === 'und' || guess.confidence < MIN_CONFIDENCE) return ORIGINAL;
  if (isPortuguese(language)) return ORIGINAL;

  const pair = { sourceLanguage: language, targetLanguage: TARGET_LANGUAGE };
  if ((await engine.translator.availability(pair)) === 'unavailable') return ORIGINAL;

  const translator = await engine.translator.create(pair);
  const translated = await translateLines(lines, translator, signal);
  return { status: 'translated', translated, sourceLanguage: language };
}

// Translates the description into Portuguese when it is written in another language. Anything that
// goes wrong (no support, doubt about the language, a failure) leaves the original as it is.
export function useTranslatedDescription(raw: string): {
  lines: DescriptionLine[];
  status: TranslationStatus;
  translated?: DescriptionLine[];
  sourceLanguage?: string;
} {
  const lines = useMemo(() => parseDescription(raw), [raw]);
  const [settled, setSettled] = useState<{ raw: string; outcome: Outcome } | null>(null);

  const cached = done.get(raw);
  const needsWork = cached === undefined && getEngine() !== null && hasTranslatableText(lines);

  useEffect(() => {
    if (!needsWork) return;
    const controller = new AbortController();
    void (async () => {
      const outcome = await translate(lines, controller.signal).catch((): Outcome => ORIGINAL);
      if (controller.signal.aborted) return;
      done.set(raw, outcome);
      setSettled({ raw, outcome });
    })();
    return () => {
      controller.abort();
    };
  }, [needsWork, lines, raw]);

  const outcome = cached ?? (settled?.raw === raw ? settled.outcome : undefined);
  if (outcome === undefined && !needsWork) return { lines, status: 'original' };
  if (outcome === undefined) return { lines, status: 'loading' };

  return {
    lines,
    status: outcome.status,
    translated: outcome.translated,
    sourceLanguage: outcome.sourceLanguage,
  };
}
