import { useLocation } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';

import { AlertArea } from '@/app/layout/AlertArea';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Button } from '@/shared/ui/primitives/button';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { toast } from '@/shared/ui/primitives/sonner';
import { PageTitle } from '@/shared/ui/PageTitle';
import { SearchField } from '@/shared/ui/SearchField';
import { cn } from '@/shared/utils/cn';

import { WORLD_CATEGORIES, WORLD_OPTION_COUNT } from '../catalog';
import type { WorldControls } from '../dev/controls';
import { useSaveWorld, useWorldCatalog } from '../hooks/useWorld';
import {
  applyEdit,
  describeEdits,
  isChanged,
  isNumeric,
  matchesQuery,
  numberError,
  plural,
  settingsOf,
  visibleGroups,
  type Edits,
} from '../logic';
import type { SettingValue, WorldCatalog, WorldConflict, WorldSetting } from '../types';

import { CategoryNav } from './CategoryNav';
import { ModGroupHeader } from './ModGroupHeader';
import { ReviewDialog } from './ReviewDialog';
import { SettingRow } from './SettingRow';

// The picker of sample states is for development: the condition stays inline, so the build drops
// the import (and the scenarios) in production.
const ScenarioPicker = import.meta.env.DEV ? lazy(() => import('../dev/ScenarioPicker')) : null;

const SUBTITLE = `${WORLD_OPTION_COUNT} opções em ${WORLD_CATEGORIES.length} categorias · valem na próxima vez que o jogo ligar`;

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
  // Values of other administrators the person chose to keep, and conflicts already decided.
  const [accepted, setAccepted] = useState<Record<string, string>>({});
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());

  const catalog: WorldCatalog | undefined = catalogQuery.data;
  const loaded = catalog !== undefined;

  useEffect(() => {
    if (loaded && hash) scrollToCategory(contentRef.current, hash, false);
  }, [loaded, hash]);

  const settings = catalog ? settingsOf(catalog.categories) : [];
  const saved = (setting: WorldSetting): SettingValue => accepted[setting.key] ?? setting.value;
  const valueOf = (setting: WorldSetting): SettingValue => edits[setting.key] ?? saved(setting);
  const conflicts = new Map<string, WorldConflict>(
    (catalog?.conflicts ?? [])
      .filter((conflict) => !decided.has(conflict.key))
      .map((conflict) => [conflict.key, conflict]),
  );

  const diff = describeEdits(settings, saved, edits);
  const changedCount = settings.filter((setting) => isChanged(setting, valueOf(setting))).length;
  const hasInvalid = settings.some((setting) => {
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
  };

  const controls: WorldControls = {
    setEdits,
    setReviewOpen,
    setQuery,
    setOnlyChanged,
    clearConflictChoices: () => {
      setAccepted({});
      setDecided(new Set());
    },
    goToCategory: (id) => {
      scrollToCategory(contentRef.current, id, false);
    },
  };

  const keepTheirs = ({ key, value }: WorldConflict) => {
    setEdits((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    setAccepted((current) => ({ ...current, [key]: value }));
    setDecided((current) => new Set(current).add(key));
  };
  const useMine = ({ key }: WorldConflict) => {
    setDecided((current) => new Set(current).add(key));
  };

  const saveEdits = () => {
    const count = diff.length;
    save.mutate(edits, {
      onSuccess: () => {
        setEdits({});
        setReviewOpen(false);
        toast.success(plural(count, 'opção salva', 'opções salvas'), {
          description: 'Valem na próxima vez que o jogo ligar.',
        });
      },
    });
  };

  const clearFilters = () => {
    setQuery('');
    setOnlyChanged(false);
  };

  const navItems = WORLD_CATEGORIES.map(({ id, name, count }) => {
    const entry = categories.find(({ category }) => category.id === id);
    return {
      id,
      name,
      count,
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
        description="O painel está sem comunicação com o servidor. Nada foi alterado. Assim que a conexão voltar, as opções aparecem aqui."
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
                  autoLinked={
                    driver !== undefined &&
                    edits[driver.key] !== undefined &&
                    edits[driver.key] !== driver.exceptValue
                  }
                  onChange={(value) => {
                    change(setting, value);
                  }}
                  onRestore={() => {
                    change(setting, setting.default);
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
          <p className="text-[13px] text-text-muted">{SUBTITLE}</p>
          <PageTitle className="mt-0.5">Mundo</PageTitle>
        </div>
        <AlertArea />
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
                setReviewOpen(false);
              }}
            >
              Descartar
            </Button>
            <Button
              aria-disabled={hasInvalid || undefined}
              onClick={() => {
                if (!hasInvalid) setReviewOpen(true);
              }}
            >
              Revisar e salvar
            </Button>
          </>
        )}
        {loaded && diff.length === 0 && !hasInvalid && (
          <span className="text-[13px] text-text-muted">
            Tudo salvo. {changedCount} opções estão diferentes do padrão.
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
        administrators={catalog?.administrators ?? []}
        saving={save.isPending}
        onKeepTheirs={keepTheirs}
        onUseMine={useMine}
        onSave={() => {
          if (diff.some(({ key }) => conflicts.has(key))) return;
          saveEdits();
        }}
      />
      {ScenarioPicker && (
        <Suspense fallback={null}>
          <ScenarioPicker controls={controls} />
        </Suspense>
      )}
    </div>
  );
}
