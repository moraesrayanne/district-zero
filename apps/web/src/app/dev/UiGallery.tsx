import { InboxIcon, PlusIcon, TrashIcon } from 'lucide-react';
import { STATE_TONES } from '@dz/shared';
import { useState, type ReactNode } from 'react';

import { Button } from '@/shared/ui/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/shared/ui/primitives/dialog';
import {
  Drawer,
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
import { Banner } from '@/shared/ui/Banner';
import { BANNER_SEVERITIES } from '@/shared/ui/banner-severity';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { EmptyState } from '@/shared/ui/EmptyState';
import { NumberField } from '@/shared/ui/NumberField';
import { PageTitle } from '@/shared/ui/PageTitle';
import { StatusBadge } from '@/shared/ui/StatusBadge';

const VARIANTS = ['primary', 'secondary', 'destructive', 'ghost'] as const;
const SIZES = ['sm', 'md', 'lg'] as const;

const TONE_LABELS = {
  on: 'Ligado',
  off: 'Desligado',
  busy: 'Ligando',
  failed: 'Falhou ao ligar',
} as const;

const SEVERITY_TITLES = {
  info: 'Nova versão do jogo',
  warning: 'Pendências não aplicadas',
  error: 'Falha do backup',
} as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border bg-surface-1 p-card">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function ButtonsSection() {
  return (
    <Section title="Button">
      {VARIANTS.map((variant) => (
        <div key={variant} className="flex flex-wrap items-center gap-2">
          <code className="w-28 font-mono text-sm text-text-2">{variant}</code>
          {SIZES.map((size) => (
            <Button key={size} variant={variant} size={size}>
              Botão {size}
            </Button>
          ))}
          <Button variant={variant} size="icon" aria-label="Adicionar">
            <PlusIcon aria-hidden />
          </Button>
          <Button variant={variant} disabled>
            Desabilitado
          </Button>
          <Button variant={variant} disabledReason="Desligue o servidor antes de continuar.">
            Indisponível
          </Button>
        </div>
      ))}
    </Section>
  );
}

function DialogsSection() {
  return (
    <Section title="Dialog e Drawer">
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
            <DialogFooter showCloseButton>
              <Button variant="destructive">
                <TrashIcon aria-hidden />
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
              <Button>Reiniciar</Button>
            </DrawerFooter>
          </DrawerContent>
        </Drawer>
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
          <SelectTrigger aria-label="Dificuldade">
            <SelectValue placeholder="Escolha a dificuldade" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>Dificuldade</SelectLabel>
              <SelectItem value="easy">Fácil</SelectItem>
              <SelectItem value="normal">Normal</SelectItem>
              <SelectItem value="hard">Difícil</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Select disabled>
          <SelectTrigger aria-label="Opção desabilitada">
            <SelectValue placeholder="Desabilitado" />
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

  return (
    <Section title="Switch">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <Switch id="gallery-switch" checked={on} onCheckedChange={setOn} />
          <label htmlFor="gallery-switch">{on ? 'Ligado' : 'Desligado'}</label>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="gallery-switch-disabled" disabled />
          <label htmlFor="gallery-switch-disabled">Desabilitado</label>
        </div>
      </div>
    </Section>
  );
}

function TabsSection() {
  return (
    <Section title="Tabs">
      <Tabs defaultValue="players">
        <TabsList aria-label="Seções de exemplo">
          <TabsTrigger value="players">Jogadores</TabsTrigger>
          <TabsTrigger value="world">Mundo</TabsTrigger>
          <TabsTrigger value="mods" disabled>
            Mods
          </TabsTrigger>
        </TabsList>
        <TabsContent value="players">Lista de jogadores.</TabsContent>
        <TabsContent value="world">Configurações do mundo.</TabsContent>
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
        <Button variant="secondary" onClick={() => toast.success('Configuração salva.')}>
          Sucesso (educado)
        </Button>
        <Button variant="secondary" onClick={() => toast.info('Backup em andamento.')}>
          Informação
        </Button>
        <Button
          variant="secondary"
          onClick={() => toast.error('Não foi possível ligar o servidor.')}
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
      <div className="max-w-xs space-y-2">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-10 w-24" />
      </div>
    </Section>
  );
}

function OtpSection() {
  const [code, setCode] = useState('');

  return (
    <Section title="InputOTP">
      <OtpInput aria-label="Código de verificação" value={code} onChange={setCode} />
      <OtpInput aria-label="Código desabilitado" disabled />
    </Section>
  );
}

function StatusBadgeSection() {
  return (
    <Section title="StatusBadge">
      <div className="flex flex-wrap gap-2">
        {STATE_TONES.map((tone) => (
          <StatusBadge key={tone} tone={tone} label={TONE_LABELS[tone]} />
        ))}
      </div>
    </Section>
  );
}

function BannerSection() {
  const [dismissed, setDismissed] = useState(false);

  return (
    <Section title="Banner">
      <div className="grid gap-2">
        {BANNER_SEVERITIES.map((severity) => (
          <Banner
            key={severity}
            severity={severity}
            title={SEVERITY_TITLES[severity]}
            action={<Button size="sm">Ver detalhes</Button>}
          >
            Texto de apoio com o que aconteceu e o que fazer.
          </Banner>
        ))}
        {!dismissed && (
          <Banner
            severity="info"
            title="Backup em andamento"
            onDismiss={() => {
              setDismissed(true);
            }}
          >
            Ligar, desligar e gravar arquivos ficam bloqueados por alguns minutos.
          </Banner>
        )}
      </div>
    </Section>
  );
}

function ConfirmDialogSection() {
  const [open, setOpen] = useState(false);
  const [failing, setFailing] = useState(false);

  async function confirm() {
    await new Promise((resolve) => setTimeout(resolve, 800));
    if (failing) throw new Error('Falha simulada');
  }

  return (
    <Section title="ConfirmDialog">
      <p className="text-sm text-text-2">
        No computador abre um diálogo; no celular, uma folha inferior.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="destructive"
          onClick={() => {
            setOpen(true);
          }}
        >
          Desligar o servidor
        </Button>
        <div className="flex items-center gap-2">
          <Switch id="gallery-confirm-fails" checked={failing} onCheckedChange={setFailing} />
          <label htmlFor="gallery-confirm-fails">Simular falha ao confirmar</label>
        </div>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="destructive"
        title="Desligar o servidor?"
        description="Quem está jogando será desconectado depois que o mundo for salvo."
        confirmLabel="Desligar"
        onConfirm={confirm}
      />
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
        action={<Button variant="secondary">Atualizar</Button>}
      >
        As ações feitas no painel vão aparecer aqui, com o autor e a data.
      </EmptyState>
    </Section>
  );
}

function NumberFieldSection() {
  const [rate, setRate] = useState<number | null>(1.5);
  const [players, setPlayers] = useState<number | null>(16);

  return (
    <Section title="NumberField">
      <div className="grid max-w-xs gap-3">
        <div className="grid gap-1">
          <label htmlFor="gallery-rate">Multiplicador (0 a 10, 1 casa decimal)</label>
          <NumberField
            id="gallery-rate"
            value={rate}
            onChange={setRate}
            min={0}
            max={10}
            step={0.1}
            decimals={1}
          />
          <p className="text-sm text-text-2">
            Valor no formulário: <code className="font-mono">{String(rate)}</code>
          </p>
        </div>
        <div className="grid gap-1">
          <label htmlFor="gallery-players">Máximo de jogadores (1 a 64)</label>
          <NumberField
            id="gallery-players"
            value={players}
            onChange={setPlayers}
            min={1}
            max={64}
            grouping
          />
        </div>
        <div className="grid gap-1">
          <label htmlFor="gallery-number-disabled">Desabilitado</label>
          <NumberField id="gallery-number-disabled" value={3} onChange={setPlayers} disabled />
        </div>
      </div>
    </Section>
  );
}

export default function UiGallery() {
  return (
    <div className="space-y-card">
      <PageTitle>Galeria de componentes</PageTitle>
      <p className="text-text-2">
        Página só de desenvolvimento, para comparar os primitivos e os componentes compartilhados
        com o design.
      </p>
      <ButtonsSection />
      <DialogsSection />
      <SelectSection />
      <SwitchSection />
      <TabsSection />
      <TooltipSection />
      <ToastSection />
      <SkeletonSection />
      <OtpSection />
      <StatusBadgeSection />
      <BannerSection />
      <ConfirmDialogSection />
      <EmptyStateSection />
      <NumberFieldSection />
    </div>
  );
}
