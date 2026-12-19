import { type CatalogEntry } from '../types';

export const combatEntries: readonly CatalogEntry[] = [
  {
    key: 'AttackBlockMovements',
    category: 'combat',
    name: 'Atacar reduz a velocidade',
    help: 'Se atacar corpo a corpo deixa você mais lento.',
  },
  {
    key: 'MultiHitZombies',
    category: 'combat',
    name: 'Acertar vários zumbis',
    help: 'Se certas armas corpo a corpo conseguem acertar vários zumbis num só golpe.',
  },
  {
    key: 'RearVulnerability',
    category: 'combat',
    name: 'Vulnerabilidade pelas costas',
    help: 'A chance de ser mordido quando um zumbi ataca por trás.',
    labels: {
      1: 'Baixa',
      2: 'Média',
      3: 'Alta',
    },
  },
  {
    key: 'FirearmUseDamageChance',
    category: 'combat',
    name: 'Chance de dano com armas de fogo',
    help: 'Troca a mecânica de chance de acertar pelo cálculo de chance de causar dano, o que dá prioridade à mira do jogador.',
    labels: {
      1: 'Desativada',
      2: 'Só zumbis',
      3: 'Todos os tipos de alvo',
    },
  },
  {
    key: 'FirearmNoiseMultiplier',
    category: 'combat',
    name: 'Ruído dos tiros',
    help: 'Multiplica a distância em que os zumbis conseguem ouvir os tiros.',
    unit: '×',
  },
  {
    key: 'FirearmJamMultiplier',
    category: 'combat',
    name: 'Emperramento das armas',
    help: 'Multiplica a chance de uma arma de fogo emperrar; com 0, o emperramento fica desativado.',
    unit: '×',
  },
  {
    key: 'FirearmMoodleMultiplier',
    category: 'combat',
    name: 'Efeito dos estados na mira',
    help: 'Multiplica o efeito dos estados do personagem (moodles) na chance de acertar; com 0, a penalidade fica desativada.',
    unit: '×',
  },
  {
    key: 'FirearmWeatherMultiplier',
    category: 'combat',
    name: 'Efeito do clima na mira',
    help: 'Multiplica o efeito do clima (vento, chuva e neblina) na chance de acertar; com 0, o efeito do clima fica desativado.',
    unit: '×',
  },
  {
    key: 'FirearmHeadGearEffect',
    category: 'combat',
    name: 'Efeito de proteção na cabeça',
    help: 'Se itens de cabeça, como máscaras de soldador, afetam a chance de acertar.',
  },
];
