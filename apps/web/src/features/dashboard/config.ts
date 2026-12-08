// The one place that reads the switch of the sample mode. On until the state API exists (E5-10,
// E5-12): then set VITE_DASHBOARD_MOCK=false at build time, or delete the mock. The scenario
// picker is a separate thing and is only ever built in development.
export const DASHBOARD_MOCK = import.meta.env.VITE_DASHBOARD_MOCK !== 'false';
