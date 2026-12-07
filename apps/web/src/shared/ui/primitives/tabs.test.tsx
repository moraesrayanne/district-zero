import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';

function renderTabs() {
  return render(
    <Tabs defaultValue="players">
      <TabsList aria-label="Seções">
        <TabsTrigger value="players">Jogadores</TabsTrigger>
        <TabsTrigger value="world">Mundo</TabsTrigger>
        <TabsTrigger value="mods">Mods</TabsTrigger>
      </TabsList>
      <TabsContent value="players">Lista de jogadores.</TabsContent>
      <TabsContent value="world">Configurações do mundo.</TabsContent>
      <TabsContent value="mods">Lista de mods.</TabsContent>
    </Tabs>,
  );
}

describe('Tabs', () => {
  it('has the tablist, tab and tabpanel roles, with the first tab selected', () => {
    renderTabs();

    expect(screen.getByRole('tablist', { name: 'Seções' })).toBeInTheDocument();
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    expect(screen.getByRole('tab', { name: 'Jogadores' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Lista de jogadores.');
  });

  it('moves between the tabs with the arrows, Home and End', async () => {
    const user = userEvent.setup();
    renderTabs();

    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Mundo' })).toHaveFocus();
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Configurações do mundo.');

    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Mods' })).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Jogadores' })).toHaveFocus();
  });

  it('puts only the panel in the Tab order after the selected tab', async () => {
    const user = userEvent.setup();
    renderTabs();

    await user.tab();
    await user.tab();

    expect(screen.getByRole('tabpanel')).toHaveFocus();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderTabs();

    expect(await axe(container)).toHaveNoViolations();
  });
});
