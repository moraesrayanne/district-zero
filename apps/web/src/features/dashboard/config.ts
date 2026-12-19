// The one place that reads the switch of the sample mode. In development it is on unless
// VITE_DASHBOARD_MOCK=false (the Painel then reads the real API, with VITE_DEV_FAKE_SESSION=false).
// The build turns the switch into a literal (vite.config.ts): the production bundle shows the real
// server unless it was built with VITE_DASHBOARD_MOCK=true. The scenario picker is a separate thing
// and is only ever built in development.
export const DASHBOARD_MOCK = import.meta.env.VITE_DASHBOARD_MOCK !== 'false';
