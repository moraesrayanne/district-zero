import { SERVER_STATUSES } from '@dz/shared';
import { InboxIcon, PlusIcon, SearchXIcon, TrashIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { PageHeader } from '@/app/layout/PageHeader';
import { Banner, type BannerTone } from '@/shared/ui/Banner';
import { ConfirmDialog, type ConfirmDialogProps } from '@/shared/ui/ConfirmDialog';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Logo, NavIcon, WifiOffIcon } from '@/shared/ui/icons';
import { NumberField } from '@/shared/ui/NumberField';
import { Button } from '@/shared/ui/primitives/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/shared/ui/primitives/dialog';
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/shared/ui/primitives/drawer';
import { OtpInput } from '@/shared/ui/primitives/input-otp';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/primitives/select';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { toast } from '@/shared/ui/primitives/sonner';
import { Switch } from '@/shared/ui/primitives/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/primitives/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/primitives/tooltip';
import { StatusBadge } from '@/shared/ui/StatusBadge';
import { STATUS_LABELS } from '@/shared/ui/status-labels';

const VARIANTS = ['primary', 'secondary', 'ghost', 'danger'] as const;
const SIZES = ['sm', 'md', 'lg'] as const;
const BADGE_SIZES = ['sm', 'md', 'lg'] as const;

const SWATCHES: { group: string; items: { name: string; className: string }[] }[] = [
  {
    group: 'Neutros',
    items: [
      { name: 'bg', className: 'bg-bg border' },
      { name: 'surface-1', className: 'bg-surface-1 border' },
      { name: 'surface-2', className: 'bg-surface-2 border' },
      { name: 'surface-3', className: 'bg-surface-3' },
      { name: 'border', className: 'bg-border' },
      { name: 'border-strong', className: 'bg-border-strong' },
      { name: 'text-subtle', className: 'bg-text-subtle' },
      { name: 'text-muted', className: 'bg-text-muted' },
      { name: 'text / accent', className: 'bg-text' },
    ],
  },
  {
    group: 'Estado do servidor',
    items: [
      { name: 'state-off', className: 'bg-state-off' },
      { name: 'state-updating', className: 'bg-state-updating' },
      { name: 'state-transition', className: 'bg-state-transition' },
      { name: 'state-on', className: 'bg-state-on' },
      { name: 'state-fault', className: 'bg-state-fault' },
    ],
  },
  {
    group: 'Marcações de campo e perigo',
    items: [
      { name: 'mark-changed', className: 'bg-mark-changed' },
      { name: 'mark-caution', className: 'bg-mark-caution' },
      { name: 'mark-locked', className: 'bg-mark-locked' },
      { name: 'danger', className: 'bg-danger' },
      { name: 'danger-bg', className: 'bg-danger-bg border' },
      { name: 'danger-border', className: 'bg-danger-border' },
    ],
  },
];

const RADII = [
  { name: 'xs · 4', className: 'rounded-xs' },
  { name: 'sm · 7', className: 'rounded-sm' },
  { name: 'md · 10', className: 'rounded-md' },
  { name: 'lg · 12', className: 'rounded-lg' },
  { name: 'xl · 16', className: 'rounded-xl' },
  { name: 'pill', className: 'rounded-pill' },
] as const;

const TYPE_SCALE = [
  { name: 'display · 30/36 · 600', className: 'text-display', sample: 'Ligado há 2 h 14 min' },
  { name: 'title · 22/28 · 600', className: 'text-title', sample: 'Painel' },
  { name: 'heading · 15/22 · 600', className: 'text-heading', sample: 'População de zumbis' },
  {
    name: 'body · 14/20 · 400',
    className: 'text-body',
    sample: 'Quando a água encanada deixa de funcionar no mundo.',
  },
  {
    name: 'small · 13/18 · 400',
    className: 'text-small text-text-muted',
    sample: 'Ray alterou 3 opções do mundo há 12 min',
  },
  {
    name: 'mono · 12/16 · 400',
    className: 'text-mono text-text-muted',
    sample: 'ZombieConfig.ZombiesCountBeforeDelete',
  },
] as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3 rounded-lg border border-border bg-surface-2 p-(--dz-card-padding)">
      <h2 className="text-heading">{title}</h2>
      {children}
    </section>
  );
}

function Caption({ children }: { children: ReactNode }) {
  return <code className="text-mono text-text-muted">{children}</code>;
}

function TokensSection() {
  return (
    <Section title="Tokens: cor, tipografia, espaço, raio, elevação">
      {SWATCHES.map(({ group, items }) => (
        <div key={group} className="grid gap-2">
          <p className="text-small text-text-muted">{group}</p>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2.5">
            {items.map(({ name, className }) => (
              <li key={name}>
                <div aria-hidden className={`h-12 rounded-[8px] ${className}`} />
                <p className="mt-1.5 text-xs font-medium">{name}</p>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="grid gap-2 border-t pt-3">
        {TYPE_SCALE.map(({ name, className, sample }) => (
          <div key={name} className="grid grid-cols-[190px_1fr] items-baseline gap-3">
            <Caption>{name}</Caption>
            <span className={className}>{sample}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-6 border-t pt-3">
        <div className="grid gap-1.5">
          <Caption>space · base 4</Caption>
          {[1, 2, 3, 4, 6, 8, 12].map((step) => (
            <div key={step} className="flex items-center gap-2.5 text-mono text-text-muted">
              <span className="w-14">
                {step} · {step * 4}
              </span>
              <span className="h-2.5 bg-text" style={{ width: step * 4 }} />
            </div>
          ))}
        </div>
        <div className="grid gap-1.5">
          <Caption>radius</Caption>
          <div className="flex flex-wrap gap-2.5">
            {RADII.map(({ name, className }) => (
              <div key={name} className="text-mono text-text-muted">
                <div className={`mb-1 h-9 w-16 border border-text-subtle ${className}`} />
                {name}
              </div>
            ))}
          </div>
        </div>
        <div className="grid gap-2.5">
          <Caption>elevation</Caption>
          <div className="rounded-[8px] border bg-surface-2 p-2.5 text-mono text-text-muted">
            0 · só borda
          </div>
          <div className="rounded-[8px] border border-border-strong bg-surface-3 p-2.5 text-mono text-text-muted shadow-1">
            1 · menus, toast
          </div>
          <div className="rounded-[8px] border border-border-strong bg-surface-3 p-2.5 text-mono text-text-muted shadow-2">
            2 · modal
          </div>
        </div>
      </div>
    </Section>
  );
}

function ButtonsSection() {
  return (
    <Section title="Button">
      <p className="text-small text-text-muted">
        Um só botão primário por área. Desativado usa aria-disabled e explica o motivo na dica.
      </p>
      {VARIANTS.map((variant) => (
        <div key={variant} className="flex flex-wrap items-center gap-2">
          <Caption>{variant}</Caption>
          {SIZES.map((size) => (
            <Button key={size} variant={variant} size={size}>
              Botão {size}
            </Button>
          ))}
          <Button variant={variant} iconStart={<PlusIcon aria-hidden className="size-3.5" />}>
            Com ícone
          </Button>
          <Button variant={variant} loading>
            Salvando
          </Button>
          <Button variant={variant} disabled>
            Desativado
          </Button>
          <Button variant={variant} disabledReason="Desligue o servidor antes de continuar.">
            Com motivo
          </Button>
        </div>
      ))}
    </Section>
  );
}

function StatusBadgeSection() {
  return (
    <Section title="StatusBadge">
      {BADGE_SIZES.map((size) => (
        <div key={size} className="flex flex-wrap items-center gap-2">
          <Caption>size {size}</Caption>
          {SERVER_STATUSES.map((status) => (
            <StatusBadge key={status} status={status} size={size} />
          ))}
        </div>
      ))}
      <p className="text-small text-text-muted">
        Sempre ícone e texto: {SERVER_STATUSES.map((status) => STATUS_LABELS[status]).join(' · ')}.
      </p>
    </Section>
  );
}

const BANNERS: { tone: BannerTone; title: string; description: string; action: string }[] = [
  {
    tone: 'danger',
    title: 'O backup de hoje falhou',
    description:
      '05 dez, 03:00 · Disco cheio: faltaram 2,1 GB para concluir. O último backup válido é de 04 dez.',
    action: 'Ver backups',
  },
  {
    tone: 'pending',
    title: 'Há mudanças pendentes não aplicadas',
    description:
      'O servidor foi ligado por fora do painel, então as mudanças abaixo ainda não estão valendo.',
    action: 'Reiniciar para aplicar',
  },
  {
    tone: 'neutral',
    title: 'Sem comunicação com o servidor',
    description:
      'Não dá para saber se ele está ligado ou desligado. Última resposta às 14:32. Tentando de novo em 10 s.',
    action: 'Tentar agora',
  },
  {
    tone: 'conflict',
    title: 'Jack também alterou "Duração da noite"',
    description:
      'Jack escolheu Longa há 2 min. Se você salvar, Sempre noite substitui a escolha dele.',
    action: 'Substituir',
  },
];

function BannerSection() {
  return (
    <Section title="Banner">
      <div className="grid gap-3">
        {BANNERS.map(({ tone, title, description, action }) => (
          <Banner
            key={tone}
            tone={tone}
            title={title}
            description={description}
            announce={false}
            actions={
              <Button size="sm" variant={tone === 'danger' ? 'danger' : 'secondary'}>
                {action}
              </Button>
            }
          />
        ))}
        <Banner
          tone="neutral"
          icon={<WifiOffIcon />}
          title="Com ícone próprio e sem botão"
          description="Para um aviso que só informa."
        />
      </div>
    </Section>
  );
}

type ConfirmExample = Pick<
  ConfirmDialogProps,
  'title' | 'description' | 'confirmLabel' | 'tone' | 'players' | 'pendingItems'
>;

const CONFIRMS: Record<string, ConfirmExample> = {
  'Desligar com jogadores': {
    title: 'Desligar com 2 jogadores online?',
    description: 'Eles serão desconectados. O jogo salva o mundo antes de desligar.',
    confirmLabel: 'Desligar mesmo assim',
    tone: 'danger',
    players: [
      { name: 'Ray', time: '1 h 02' },
      { name: 'Jack', time: '41 min' },
    ],
  },
  'Reiniciar com pendências': {
    title: 'Reiniciar o servidor?',
    description:
      'Os jogadores online serão desconectados por alguns minutos. As mudanças de Jack serão aplicadas junto.',
    confirmLabel: 'Reiniciar e aplicar',
    players: [{ name: 'Ray', time: '1 h 02' }],
    pendingItems: [
      { who: 'Ray', text: 'alterou 3 opções do mundo' },
      { who: 'Jack', text: "instalou '69 Ford Mustang", notMine: true },
    ],
  },
  'Pergunta simples': {
    title: 'Descartar as mudanças?',
    description: 'Os valores anteriores serão restaurados.',
    confirmLabel: 'Descartar',
  },
};

function ConfirmDialogSection() {
  const [current, setCurrent] = useState<string | null>(null);
  const [failing, setFailing] = useState(false);

  async function confirm() {
    await new Promise((resolve) => setTimeout(resolve, 800));
    if (failing) throw new Error('Falha simulada');
  }

  const example = current ? CONFIRMS[current] : undefined;

  return (
    <Section title="ConfirmDialog e BottomSheet">
      <p className="text-small text-text-muted">
        No computador abre um diálogo; no celular (até 767 px), uma folha inferior. O foco começa em
        Cancelar.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {Object.keys(CONFIRMS).map((name) => (
          <Button
            key={name}
            variant="secondary"
            onClick={() => {
              setCurrent(name);
            }}
          >
            {name}
          </Button>
        ))}
        <Switch
          id="gallery-confirm-fails"
          aria-label="Simular falha ao confirmar"
          checked={failing}
          onCheckedChange={setFailing}
          labels={{ on: 'Falha ligada', off: 'Falha desligada' }}
        />
      </div>
      {example && (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setCurrent(null);
          }}
          onConfirm={confirm}
          {...example}
        />
      )}
    </Section>
  );
}

function DialogsSection() {
  return (
    <Section title="Dialog e Drawer (primitivos)">
      <div className="flex flex-wrap gap-2">
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary">Abrir Dialog</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Excluir o backup?</DialogTitle>
              <DialogDescription>Esta ação não pode ser desfeita.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">Cancelar</Button>
              </DialogClose>
              <Button variant="danger" iconStart={<TrashIcon aria-hidden className="size-3.5" />}>
                Excluir
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Drawer>
          <DrawerTrigger asChild>
            <Button variant="secondary">Abrir Drawer</Button>
          </DrawerTrigger>
          <DrawerContent>
            <DrawerHeader>
              <DrawerTitle>Reiniciar o servidor?</DrawerTitle>
              <DrawerDescription>Quem está jogando será desconectado.</DrawerDescription>
            </DrawerHeader>
            <DrawerFooter>
              <Button size="lg">Reiniciar</Button>
              <DrawerClose asChild>
                <Button size="lg" variant="secondary">
                  Cancelar
                </Button>
              </DrawerClose>
            </DrawerFooter>
          </DrawerContent>
        </Drawer>
      </div>
    </Section>
  );
}

function EmptyStateSection() {
  return (
    <Section title="EmptyState">
      <EmptyState
        icon={<InboxIcon />}
        title="Nenhuma atividade ainda"
        headingAs="h3"
        description="As ações feitas no painel vão aparecer aqui, com o autor e a data."
      />
      <EmptyState
        icon={<SearchXIcon />}
        title='Nenhum mod encontrado para "mustang"'
        headingAs="h3"
        description="Tente um nome mais curto ou em inglês, como aparece na Steam."
        actions={
          <>
            <Button variant="secondary">Limpar busca</Button>
            <Button>Instalar por ID</Button>
          </>
        }
      />
    </Section>
  );
}

function NumberFieldSection() {
  const [zombies, setZombies] = useState<number | null>(6000);
  const [loot, setLoot] = useState<number | null>(1);
  const [players, setPlayers] = useState<number | null>(16);
  const [minutes, setMinutes] = useState<number | null>(30);

  return (
    <Section title="NumberField">
      <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <label htmlFor="gallery-zombies" className="text-[13px] font-medium">
            Limite de zumbis antes de apagar
          </label>
          <NumberField
            id="gallery-zombies"
            value={zombies}
            onChange={setZombies}
            min={0}
            max={5000}
            unit="zumbis"
            grouping
          />
          <Caption>erro de limite: tente 6000</Caption>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="gallery-loot" className="text-[13px] font-medium">
            Multiplicador de loot
          </label>
          <NumberField
            id="gallery-loot"
            value={loot}
            onChange={setLoot}
            min={0.1}
            max={100}
            step={0.1}
            decimals={2}
            unit="×"
          />
          <p className="text-[12.5px] text-text-muted">Entre 0,10 e 100,00</p>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="gallery-players" className="text-[13px] font-medium">
            Máximo de jogadores
          </label>
          <NumberField
            id="gallery-players"
            value={players}
            onChange={setPlayers}
            min={1}
            max={64}
            error="O servidor recusou este valor."
          />
          <Caption>erro vindo do formulário</Caption>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="gallery-minutes" className="text-[13px] font-medium">
            Desligar após
          </label>
          <NumberField
            id="gallery-minutes"
            value={minutes}
            onChange={setMinutes}
            min={5}
            max={240}
            unit="min"
            disabled
          />
          <Caption>desativado</Caption>
        </div>
      </div>
    </Section>
  );
}

function SelectSection() {
  const [value, setValue] = useState('');

  return (
    <Section title="Select">
      <div className="grid max-w-xs gap-3">
        <Select value={value} onValueChange={setValue}>
          <SelectTrigger aria-label="Duração da noite">
            <SelectValue placeholder="Escolha a duração" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>Duração da noite</SelectLabel>
              <SelectItem value="always">Sempre noite</SelectItem>
              <SelectItem value="long">Longa</SelectItem>
              <SelectItem value="normal" isDefault>
                Normal
              </SelectItem>
              <SelectItem value="short">Curta</SelectItem>
              <SelectItem value="day">Sempre dia</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Select disabled>
          <SelectTrigger aria-label="Opção desativada">
            <SelectValue placeholder="Desativado" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Nenhuma</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Section>
  );
}

function SwitchSection() {
  const [on, setOn] = useState(true);
  const [auto, setAuto] = useState(false);

  return (
    <Section title="Switch">
      <div className="grid max-w-sm gap-3">
        <div className="flex items-center justify-between">
          <span id="gallery-switch-label" className="text-[13px] font-medium">
            Terra acima do chão
          </span>
          <Switch aria-labelledby="gallery-switch-label" checked={on} onCheckedChange={setOn} />
        </div>
        <div className="flex items-center justify-between">
          <span id="gallery-switch-auto" className="text-[13px] font-medium">
            Desligamento automático
          </span>
          <Switch
            aria-labelledby="gallery-switch-auto"
            checked={auto}
            onCheckedChange={setAuto}
            labels={{ on: 'Ativo', off: 'Inativo' }}
          />
        </div>
        <div className="flex items-center justify-between">
          <span id="gallery-switch-off" className="text-[13px] font-medium">
            Desativado
          </span>
          <Switch aria-labelledby="gallery-switch-off" disabled />
        </div>
      </div>
    </Section>
  );
}

function TabsSection() {
  return (
    <Section title="Tabs">
      <Tabs defaultValue="workshop">
        <TabsList aria-label="Origem dos mods">
          <TabsTrigger value="workshop">Workshop</TabsTrigger>
          <TabsTrigger value="installed">
            Instalados <span className="font-mono text-xs">12</span>
          </TabsTrigger>
          <TabsTrigger value="later" disabled>
            Em breve
          </TabsTrigger>
        </TabsList>
        <TabsContent value="workshop" className="text-sm text-text-muted">
          Mods da Steam Workshop.
        </TabsContent>
        <TabsContent value="installed" className="text-sm text-text-muted">
          Mods já instalados no servidor.
        </TabsContent>
      </Tabs>
    </Section>
  );
}

function TooltipSection() {
  return (
    <Section title="Tooltip">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="secondary">Passe o mouse ou use o teclado</Button>
        </TooltipTrigger>
        <TooltipContent>Abre no foco do teclado também.</TooltipContent>
      </Tooltip>
    </Section>
  );
}

function ToastSection() {
  return (
    <Section title="Toast">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() =>
            toast.success("'69 Ford Mustang instalado", {
              description: 'Vale na próxima vez que o jogo ligar.',
            })
          }
        >
          Sucesso (educado)
        </Button>
        <Button variant="secondary" onClick={() => toast.info('Backup em andamento.')}>
          Informação
        </Button>
        <Button
          variant="secondary"
          onClick={() =>
            toast.error('Não foi possível salvar', {
              description: 'O servidor não respondeu. Suas mudanças continuam aqui.',
              action: { label: 'Tentar de novo', onClick: () => undefined },
            })
          }
        >
          Erro (assertivo)
        </Button>
      </div>
    </Section>
  );
}

function SkeletonSection() {
  return (
    <Section title="Skeleton">
      <div className="max-w-[260px] rounded-lg border bg-surface-2 p-(--dz-card-padding)">
        <Skeleton className="h-3 w-[60px]" />
        <Skeleton className="mt-2.5 h-[22px] w-[90px] rounded-[5px]" />
        <Skeleton className="mt-3 h-[22px] rounded-[5px]" />
      </div>
    </Section>
  );
}

function OtpSection() {
  const [code, setCode] = useState('');

  return (
    <Section title="OtpInput">
      <div className="grid max-w-sm gap-4">
        <div className="grid gap-2.5">
          <label htmlFor="gallery-otp" className="text-[13px] font-medium">
            Código de 6 dígitos
          </label>
          <OtpInput id="gallery-otp" value={code} onChange={setCode} />
        </div>
        <OtpInput aria-label="Código inválido" value="123456" aria-invalid />
        <OtpInput aria-label="Código desativado" disabled />
      </div>
    </Section>
  );
}

function BrandSection() {
  return (
    <Section title="Logo e ícones do menu">
      <div className="flex flex-wrap items-center gap-5 text-text-muted">
        <Logo size={40} />
        {(['painel', 'mods', 'mundo', 'atividade', 'backups', 'log'] as const).map((name) => (
          <span key={name} className="flex items-center gap-2 text-[13px]">
            <NavIcon name={name} />
            {name}
          </span>
        ))}
      </div>
    </Section>
  );
}

export default function UiGallery() {
  return (
    <>
      <PageHeader title="Galeria de componentes" />
      <p className="text-sm text-text-muted">
        Página só de desenvolvimento, para comparar os tokens, os primitivos e os componentes
        compartilhados com o design em docs/design.
      </p>
      <TokensSection />
      <ButtonsSection />
      <StatusBadgeSection />
      <BannerSection />
      <ConfirmDialogSection />
      <DialogsSection />
      <EmptyStateSection />
      <NumberFieldSection />
      <SelectSection />
      <SwitchSection />
      <TabsSection />
      <TooltipSection />
      <ToastSection />
      <SkeletonSection />
      <OtpSection />
      <BrandSection />
    </>
  );
}
