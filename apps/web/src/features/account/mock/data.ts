import type { AccountOverview } from '../types';

// Names, devices and cities are made up (DZ Conta).
export function sampleOverview(): AccountOverview {
  return {
    username: 'ray',
    role: 'administradora',
    passwordChangedAt: '12 nov.',
    totpConfiguredAt: '12 nov.',
    sessions: [
      {
        id: 's1',
        device: 'Chrome no Windows',
        deviceKind: 'desktop',
        lastSeen: 'Agora',
        place: 'São Paulo',
        current: true,
      },
      {
        id: 's2',
        device: 'Safari no iPhone',
        deviceKind: 'phone',
        lastSeen: 'Há 2 h',
        place: 'São Paulo',
        current: false,
      },
      {
        id: 's3',
        device: 'Firefox no Linux',
        deviceKind: 'desktop',
        lastSeen: 'Ontem, 22:14',
        place: 'Campinas',
        current: false,
      },
    ],
  };
}
