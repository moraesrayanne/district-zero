import { buildServer } from './app/http';

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? '0.0.0.0';

buildServer().listen(port, host, () => {
  console.log(`controller listening on http://${host}:${port}`);
});
