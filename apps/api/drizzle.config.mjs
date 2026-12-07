import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/spike/schema.ts',
  out: './src/spike/migrations',
});
