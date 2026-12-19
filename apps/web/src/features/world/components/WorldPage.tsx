import { SettingValueInvalidDetails, WORLD_CATEGORY_INFO } from '@dz/shared';
import { useLocation } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

import { AlertArea } from '@/app/layout/AlertArea';
import { useIsOperator, useSessionUser } from '@/features/auth';
import { ERROR_MESSAGES, isApiError } from '@/shared/api/errors';
import { Banner } from '@/shared/ui/Banner';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Button } from '@/shared/ui/primitives/button';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { toast } from '@/shared/ui/primitives/sonner';
import { PageTitle } from '@/shared/ui/PageTitle';
import { SearchField } from '@/shared/ui/SearchField';
import { authorName } from '@/shared/utils/author';
import { cn } from '@/shared/utils/cn';

import { useSaveWorld, useWorldCatalog } from '../hooks/useWorld';
import {
  applyEdit,
  describeEdits,
  isChanged,
  conflictOf,
  isLinkedEdit,
  isNumeric,
  matchesQuery,
  numberError,
  plural,
  problemMessage,
  settingsOf,
  visibleGroups,
  type Edits,
} from '../logic';
import type { SettingValue, WorldCatalog, WorldConflict, WorldSetting } from '../types';

import { CategoryNav } from './CategoryNav';
import { ModGroupHeader } from './ModGroupHeader';
import { ReviewDialog } from './ReviewDialog';
import { SettingRow } from './SettingRow';

const WHEN = 'valem na próxima vez que o jogo ligar';
const SAVED_TEXT = 'As mudanças valem na próxima vez que o jogo ligar.';
// The server was on: the change is kept as pending and the Painel lists it.
const CONFLICT_TEXT =
  'Outra pessoa alterou opções que você também mudou. Decida cada conflito marcado e salve de novo. Nada foi gravado.';
const PENDING_TEXT = `${SAVED_TEXT} Ficam nas pendências do Painel até o servidor desligar ou reiniciar.`;

// The two causes the API names when the files cannot be read are told as they are; any other
// failure is a server that does not answer.
const FILE_ERRORS: readonly string[] = ['SANDBOX_VARS_INVALID', 'INI_UNREADABLE'];

function readErrorText(error: unknown): string {
  if (isApiError(error) && FILE_ERRORS.includes(error.code)) return error.message;
  return 'O painel está sem comunicação com o servidor. Nada foi alterado. Assim que a conexão voltar, as opções aparecem aqui.';
}

function scrollToCategory(container: HTMLElement | null, id: string, smooth: boolean) {
  const target = container?.querySelector<HTMLElement>(`[data-cat="${id}"]`);
  if (!container || !target) return;
  container.scrollTo({ top: target.offsetTop - 8, behavior: smooth ? 'smooth' : 'auto' });
}

function WorldSkeleton() {
  return (
    <div role="status" className="mt-3.5 flex flex-col">
      <span className="sr-only">Carregando as opções do mundo</span>
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          aria-hidden
          className="grid grid-cols-[1fr_280px] gap-5 border-b border-surface-3 py-[18px]"
        >
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3.5 w-[40%]" />
            <Skeleton className="h-[11px] w-3/4" />
          </div>
          <Skeleton className="h-9 rounded-[8px]" />
        </div>
      ))}
    </div>
  );
}

// The Mundo screen (DZ Mundo): every option of the game's file in one list, with the categories
// as shortcuts, the edits kept on the page until "Revisar e salvar" writes them.
export function WorldPage() {
  const catalogQuery = useWorldCatalog();
  const save = useSaveWorld();
  const hash = useLocation({ select: (location) => location.hash });
  const contentRef = useRef<HTMLDivElement>(null);
  const [edits, setEdits] = useState<Edits>({});
  const [query, setQuery] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  // The decisions about the change of someone else on an option the person edited: keep theirs
  // (the edit is dropped and their value shows) or use mine (the key goes in `replace`).
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const [replacing, setReplacing] = useState<ReadonlySet<string>>(new Set());
  const [announcement, setAnnouncement] = useState('');
  const [announced, setAnnounced] = useState('');
  const me = useSessionUser()?.id ?? null;
  const readOnly = useIsOperator();
  // What the server refused: by option (a value that does not fit) or as a whole (a reason that is
  // not about one option). The edits stay in both cases.
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string>();
  const focusAfterClose = useRef<string | null>(null);

  const catalog: WorldCatalog | undefined = catalogQuery.data;
  const loaded = catalog !== undefined;

  useEffect(() => {
    if (loaded && hash) scrollToCategory(contentRef.current, hash, false);
  }, [loaded, hash]);

  const settings = catalog ? settingsOf(catalog.categories) : [];
  const optionCount = (catalog?.categories ?? []).reduce((sum, { count }) => sum + count, 0);
  const subtitle = catalog
    ? `${plural(optionCount, 'opção', 'opções')} em ${plural(catalog.categories.length, 'categoria', 'categorias')} · ${WHEN}`
    : `Opções do jogo · ${WHEN}`;
  // Who this person is comes from the session, never from comparing names. The server stays the
  // authority: a refusal with CHANGE_CONFLICT reads the options again and the same rule applies.
  const saved = (setting: WorldSetting): SettingValue =>
    kept.has(setting.key) && setting.pending ? setting.pending.value : setting.value;
  const valueOf = (setting: WorldSetting): SettingValue => edits[setting.key] ?? saved(setting);
  const contested = new Map<string, WorldConflict>(
    settings.flatMap((setting) => {
      const conflict = conflictOf(setting, edits, me);
      return conflict ? [[setting.key, conflict] as const] : [];
    }),
  );
  const conflicts = new Map([...contested].filter(([key]) => !replacing.has(key)));
  const replacingMap = new Map([...contested].filter(([key]) => replacing.has(key)));

  // The live text: said when someone else's change appears on an option the person edited, or
  // goes away. What the person decides on their own is not news.
  const contestedKeys = [...contested.keys()].join('|');
  if (announced !== contestedKeys) {
    const before = new Set(announced === '' ? [] : announced.split('|'));
    const added = [...contested.values()].filter(({ key }) => !before.has(key));
    const gone = [...before].filter((key) => {
      const pending = settings.find((setting) => setting.key === key)?.pending;
      return !pending || (pending.author.kind === 'user' && pending.author.id === me);
    });
    setAnnounced(contestedKeys);
    if (added.length > 0) {
      setAnnouncement(
        added
          .map((c) => `${authorName(c.author)} alterou ${c.name} enquanto você revisava.`)
          .join(' '),
      );
    } else if (gone.length > 0) {
      setAnnouncement('Um conflito deixou de existir: a outra mudança saiu das pendências.');
    }
  }

  const diff = describeEdits(settings, saved, edits);
  const changedCount = settings.filter((setting) => isChanged(setting, valueOf(setting))).length;
  const hasInvalid =
    Object.keys(serverErrors).length > 0 ||
    settings.some((setting) => {
      const edit = edits[setting.key];
      return edit !== undefined && isNumeric(setting) && numberError(setting, edit) !== null;
    });
  const filtering = query.trim() !== '' || onlyChanged;
  const matches = (setting: WorldSetting) =>
    matchesQuery(setting, query) && (!onlyChanged || isChanged(setting, valueOf(setting)));

  const categories = (catalog?.categories ?? []).map((category) => ({
    category,
    groups: visibleGroups(category, matches, filtering),
  }));
  const visible = categories.filter(({ groups }) => groups.length > 0);
  const nothingToShow = loaded && visible.length === 0;

  const change = (setting: WorldSetting, value: SettingValue) => {
    setEdits((current) => applyEdit(settings, saved, current, setting.key, value));
    const touched = [setting.key, setting.drives?.key];
    setServerErrors((current) => {
      if (!touched.some((key) => key !== undefined && key in current)) return current;
      return Object.fromEntries(Object.entries(current).filter(([key]) => !touched.includes(key)));
    });
  };

  const focusOption = (key: string) => {
    const row = contentRef.current?.querySelector<HTMLElement>(`[data-setting="${key}"]`);
    const field =
      row?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      row?.querySelector<HTMLElement>('input, button[role="combobox"], button[role="switch"]');
    field?.focus();
    field?.scrollIntoView?.({ block: 'center' });
  };

  // The server named the options whose value does not fit: each gets its message, the dialog
  // closes and the focus goes to the first of them in the order of the list.
  const showProblems = (details: unknown): boolean => {
    const parsed = SettingValueInvalidDetails.safeParse(details);
    if (!parsed.success) return false;

    const errors: Record<string, string> = {};
    for (const { key, reason } of parsed.data.problems) {
      const setting = settings.find((candidate) => candidate.key === key);
      if (setting && errors[key] === undefined) errors[key] = problemMessage(setting, reason);
    }
    const first = settings.find((setting) => errors[setting.key] !== undefined);
    if (!first) return false;

    setServerErrors(errors);
    setSaveError(undefined);
    clearFilters();
    focusAfterClose.current = first.key;
    setReviewOpen(false);
    return true;
  };

  const keepTheirs = ({ key }: WorldConflict) => {
    const driven = settings.find((setting) => setting.key === key)?.drives?.key;
    setEdits((current) => {
      const next = { ...current };
      delete next[key];
      if (driven) delete next[driven];
      return next;
    });
    setKept((current) => new Set(current).add(key));
  };
  const useMine = ({ key }: WorldConflict) => {
    setReplacing((current) => new Set(current).add(key));
  };
  const decideAgain = ({ key }: WorldConflict) => {
    setReplacing((current) => new Set([...current].filter((other) => other !== key)));
  };

  // Only the keys that still have a change of someone else waiting go in `replace`.
  const replaceKeys = () =>
    [...replacing].filter((key) => replacingMap.has(key) && edits[key] !== undefined);

  const saveEdits = () => {
    const count = diff.length;
    if (save.isPending) return;
    save.mutate(
      { settings, edits, replace: replaceKeys() },
      {
        onSuccess: ({ result }) => {
          setEdits({});
          setServerErrors({});
          setSaveError(undefined);
          setKept(new Set());
          setReplacing(new Set());
          setReviewOpen(false);
          toast.success(plural(count, 'opção salva', 'opções salvas'), {
            description: result === 'pending' ? PENDING_TEXT : SAVED_TEXT,
          });
        },
        onError: (error) => {
          if (isApiError(error) && error.code === 'SETTING_VALUE_INVALID') {
            if (showProblems(error.details)) return;
          }
          if (isApiError(error) && error.code === 'CHANGE_CONFLICT') {
            setSaveError(CONFLICT_TEXT);
            return;
          }
          setSaveError(isApiError(error) ? error.message : ERROR_MESSAGES.INTERNAL_ERROR);
        },
      },
    );
  };

  const clearFilters = () => {
    setQuery('');
    setOnlyChanged(false);
  };

  const navItems = WORLD_CATEGORY_INFO.map(({ id, name }) => {
    const entry = categories.find(({ category }) => category.id === id);
    return {
      id,
      name,
      count: entry?.category.count,
      hasChanged:
        entry?.category.groups.some((group) =>
          group.settings.some((setting) => isChanged(setting, valueOf(setting))),
        ) ?? false,
      empty: loaded && (entry?.groups.length ?? 0) === 0,
    };
  });

  let body;
  if (catalogQuery.isError) {
    body = (
      <EmptyState
        title="Não foi possível ler as configurações do servidor"
        description={readErrorText(catalogQuery.error)}
        actions={
          <Button
            loading={catalogQuery.isFetching}
            onClick={() => {
              void catalogQuery.refetch();
            }}
          >
            Tentar de novo
          </Button>
        }
        className="mt-5 p-9"
      />
    );
  } else if (!loaded) {
    body = <WorldSkeleton />;
  } else if (nothingToShow) {
    body = (
      <EmptyState
        title={
          query.trim()
            ? `Nenhuma opção encontrada para "${query}"`
            : 'Nenhuma opção alterada do padrão'
        }
        description={
          query.trim()
            ? 'A busca procura no nome em português, na chave técnica e na descrição.'
            : 'Todas as opções estão com o valor padrão do jogo.'
        }
        actions={
          <Button variant="secondary" onClick={clearFilters}>
            Limpar filtros
          </Button>
        }
        className="mt-5 p-9"
      />
    );
  } else {
    body = visible.map(({ category, groups }) => (
      <section
        key={category.id}
        data-cat={category.id}
        aria-labelledby={`world-${category.id}`}
        className="pt-5"
      >
        <div className="flex items-baseline gap-2.5 border-b border-border pb-2">
          <h2 id={`world-${category.id}`} className="text-[15px] font-semibold">
            {category.name}
          </h2>
          <span className="font-mono text-xs text-text-faint">
            {plural(category.count, 'opção', 'opções')}
          </span>
          {category.note && (
            <span className="ml-auto text-[12.5px] text-text-muted">{category.note}</span>
          )}
        </div>
        {groups.map((group) => (
          <div key={group.name ?? 'options'}>
            {group.name && <ModGroupHeader group={group} />}
            {group.emptyNote && group.settings.length === 0 && (
              <p className="mt-1.5 mb-2 flex items-center gap-2.5 rounded-[9px] border border-dashed border-border-strong px-3.5 py-3 text-[13px] text-text-dim">
                {group.emptyNote}
              </p>
            )}
            {group.settings.map((setting) => {
              const driver = setting.drivenBy;
              return (
                <SettingRow
                  key={setting.key}
                  setting={setting}
                  value={valueOf(setting)}
                  saved={saved(setting)}
                  conflict={conflicts.get(setting.key)}
                  autoLinked={driver !== undefined && isLinkedEdit(setting, edits)}
                  serverError={serverErrors[setting.key]}
                  readOnly={readOnly}
                  onChange={(value) => {
                    change(setting, value);
                  }}
                  onRestore={() => {
                    if (setting.default !== undefined) change(setting, setting.default);
                  }}
                />
              );
            })}
          </div>
        ))}
      </section>
    ));
  }

  return (
    <div className="-mx-[26px] -mt-[22px] -mb-8 flex h-dvh flex-col">
      <div className="flex flex-col gap-3.5 border-b border-surface-3 px-[26px] pt-[22px] pb-3.5">
        <div>
          <p className="text-[13px] text-text-muted">{subtitle}</p>
          <PageTitle className="mt-0.5">Mundo</PageTitle>
        </div>
        <AlertArea>
          {readOnly && (
            <Banner
              tone="neutral"
              title="Seu perfil só pode ver o Mundo"
              description="Mudar as opções do jogo é com o Administrador. Os campos aparecem só para leitura."
            />
          )}
        </AlertArea>
        <div className="flex items-center gap-2.5">
          <SearchField
            aria-label="Buscar opções"
            placeholder="Buscar por nome, chave ou descrição"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
          <button
            type="button"
            aria-pressed={onlyChanged}
            onClick={() => {
              setOnlyChanged(!onlyChanged);
            }}
            className={cn(
              'flex cursor-pointer items-center gap-2 rounded-[8px] border px-3 py-2 text-[13px] font-medium',
              onlyChanged
                ? 'border-mark-changed bg-mark-changed-bg'
                : 'border-border-strong bg-transparent',
            )}
          >
            <span aria-hidden className="size-[7px] rounded-full bg-mark-changed" />
            Só alteradas do padrão
            <span className="font-mono text-xs text-mark-changed-fg">{changedCount}</span>
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <CategoryNav
          categories={navItems}
          onSelect={(id) => scrollToCategory(contentRef.current, id, true)}
        />
        <div
          ref={contentRef}
          className="relative min-w-0 flex-1 overflow-y-auto px-[26px] pt-1.5 pb-10 [scrollbar-width:thin]"
        >
          {body}
        </div>
      </div>

      <div className="flex flex-none items-center gap-3 border-t border-border bg-surface-1 px-[26px] py-3">
        {diff.length > 0 && (
          <>
            <span aria-hidden className="size-2 rounded-full bg-mark-changed" />
            <div>
              <p className="text-[13.5px] font-semibold">
                {plural(diff.length, 'alteração não salva', 'alterações não salvas')}
              </p>
              <p className="text-[12.5px] text-text-muted">Vale na próxima vez que o jogo ligar.</p>
            </div>
            <Button
              variant="ghost"
              className="ml-auto"
              onClick={() => {
                setEdits({});
                setServerErrors({});
                setKept(new Set());
                setReplacing(new Set());
                setReviewOpen(false);
              }}
            >
              Descartar
            </Button>
            <Button
              aria-disabled={hasInvalid || undefined}
              onClick={() => {
                if (hasInvalid) return;
                setSaveError(undefined);
                setAnnouncement('');
                setReviewOpen(true);
              }}
            >
              Revisar e salvar
            </Button>
          </>
        )}
        {loaded && diff.length === 0 && !hasInvalid && !readOnly && (
          <span className="text-[13px] text-text-muted">
            Tudo salvo. {changedCount} opções estão diferentes do padrão.
          </span>
        )}
        {loaded && readOnly && (
          <span className="text-[13px] text-text-muted">
            {changedCount} opções estão diferentes do padrão.
          </span>
        )}
        {hasInvalid && (
          <span role="alert" className="text-[12.5px] font-medium text-state-fault-fg">
            Corrija os campos com erro para salvar.
          </span>
        )}
      </div>

      <ReviewDialog
        open={reviewOpen && diff.length > 0}
        onOpenChange={setReviewOpen}
        diff={diff}
        conflicts={conflicts}
        replacing={replacingMap}
        progress={{
          done: replacingMap.size,
          total: contested.size,
        }}
        announcement={announcement}
        saving={save.isPending}
        error={saveError}
        onCloseAutoFocus={(event) => {
          const key = focusAfterClose.current;
          if (key === null) return;
          focusAfterClose.current = null;
          event.preventDefault();
          focusOption(key);
        }}
        onKeepTheirs={keepTheirs}
        onUseMine={useMine}
        onDecideAgain={decideAgain}
        onSave={() => {
          if (diff.some(({ key }) => conflicts.has(key))) return;
          saveEdits();
        }}
      />
    </div>
  );
}
