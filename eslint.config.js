import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import boundaries from 'eslint-plugin-boundaries';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const ENTRY_POINT = 'index.{ts,tsx}';

// Folders are listed most specific first: a file belongs to its closest element.
const elements = [
  { type: 'api-core', pattern: 'apps/api/src/core' },
  { type: 'api-platform', pattern: 'apps/api/src/platform' },
  { type: 'api-module', pattern: 'apps/api/src/modules/*', capture: ['module'] },
  { type: 'api-app', pattern: 'apps/api/src/app' },
  { type: 'api', pattern: 'apps/api' },
  { type: 'web-app', pattern: 'apps/web/src/app' },
  { type: 'web-routes', pattern: 'apps/web/src/routes' },
  { type: 'web-feature', pattern: 'apps/web/src/features/*', capture: ['feature'] },
  { type: 'web-shared', pattern: 'apps/web/src/shared' },
  { type: 'web', pattern: 'apps/web' },
  { type: 'controller', pattern: 'apps/controller' },
  { type: 'shared-controller', pattern: 'packages/shared/src/controller' },
  { type: 'shared', pattern: 'packages/shared' },
].map((element) => ({ ...element, partialMatch: false }));

const boundaryPolicies = [
  {
    from: { element: { type: 'api-core' } },
    disallow: [
      { to: { element: { types: ['api-platform', 'api-module', 'api-app'] } } },
      { to: { module: { origin: 'core' } } },
      {
        to: {
          module: {
            source: [
              'fastify',
              '@fastify/*',
              'drizzle-orm',
              'better-sqlite3',
              'sqlite3',
              'libsql',
              '@libsql/*',
            ],
          },
        },
      },
    ],
    message:
      'api core/ must stay pure: no platform/, modules/, app/, Node built-ins, Fastify or database',
  },
  {
    from: { element: { type: 'api-module' } },
    disallow: { to: { element: { type: 'api-module', fileInternalPath: `!${ENTRY_POINT}` } } },
    message: 'Another API module is reachable only through its index.ts',
  },
  {
    from: { element: { types: ['web-feature', 'web-routes'] } },
    disallow: { to: { element: { type: 'web-feature', fileInternalPath: `!${ENTRY_POINT}` } } },
    message: 'A web feature is reachable only through its index.ts',
  },
  {
    from: { element: { type: 'web-shared' } },
    disallow: { to: { element: { types: ['web-feature', 'web-routes', 'web-app'] } } },
    message: 'web shared/ must not import features/, routes/ or app/',
  },
  {
    from: { element: { type: 'web*' } },
    disallow: [
      { to: { element: { type: 'shared-controller' } } },
      { dependency: { source: '@dz/shared/controller' } },
    ],
    message: 'The web app must not import @dz/shared/controller: it would ship to the browser',
  },
  {
    from: { element: { type: 'controller' } },
    disallow: [{ to: { element: { type: 'shared' } } }, { dependency: { source: '@dz/shared' } }],
    message: 'The controller may import only @dz/shared/controller',
  },
  {
    from: { element: { type: 'shared*' } },
    disallow: [
      { to: { element: { types: ['api*', 'web*', 'controller'] } } },
      {
        dependency: {
          source: [
            '@dz/api',
            '@dz/api/**',
            '@dz/web',
            '@dz/web/**',
            '@dz/controller',
            '@dz/controller/**',
          ],
        },
      },
    ],
    message: '@dz/shared must not import anything from apps/',
  },
];

const CONTROLLER_CONNECTION_MESSAGE =
  'The controller opens no connection besides the Docker requests of docker-client.ts';

const CONTROLLER_FORBIDDEN_MODULES = {
  group: [
    'child_process',
    'fs',
    'fs/*',
    'net',
    'dgram',
    'worker_threads',
    'https',
    'http2',
    'tls',
    'cluster',
  ].flatMap((name) => [name, `node:${name}`]),
  message: 'The controller reads no files, runs no programs and opens no connections (ADR-0006)',
};

const CONTROLLER_HTTP_CLIENT = {
  group: ['http', 'node:http'],
  importNames: ['request', 'get', 'ClientRequest'],
  message: CONTROLLER_CONNECTION_MESSAGE,
};

// `import * as http from 'node:http'` followed by `http.request(...)`.
const CONTROLLER_HTTP_CLIENT_CALL = {
  selector: "MemberExpression[object.name='http'][property.name=/^(request|get|ClientRequest)$/]",
  message: CONTROLLER_CONNECTION_MESSAGE,
};

export default defineConfig(
  globalIgnores([
    '**/dist/',
    '**/coverage/',
    '.yarn/',
    '**/playwright-report/',
    'apps/web/src/routeTree.gen.ts',
  ]),

  js.configs.recommended,

  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: globals.node },
  },

  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  {
    files: ['apps/api/**/*.ts', 'apps/controller/**/*.ts'],
    languageOptions: { globals: globals.node },
  },

  {
    files: ['apps/api/src/**/*.ts'],
    ignores: ['apps/api/src/platform/config/**'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'process',
          property: 'env',
          message:
            'Read the configuration from platform/config/ (the only place that reads process.env)',
        },
      ],
    },
  },

  {
    // The controller holds the power of root over the Docker socket (ADR-0006): it reads no files
    // and opens no connection besides the Docker requests of docker-client.ts. Tests are exempt.
    files: ['apps/controller/src/**/*.ts'],
    ignores: ['apps/controller/src/**/*.test.ts', 'apps/controller/src/test-support/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [CONTROLLER_FORBIDDEN_MODULES, CONTROLLER_HTTP_CLIENT] },
      ],
      'no-restricted-syntax': ['error', CONTROLLER_HTTP_CLIENT_CALL],
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: CONTROLLER_CONNECTION_MESSAGE },
        { name: 'WebSocket', message: CONTROLLER_CONNECTION_MESSAGE },
      ],
    },
  },

  {
    files: ['apps/controller/src/docker-client.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [CONTROLLER_FORBIDDEN_MODULES] }],
      'no-restricted-syntax': 'off',
    },
  },

  {
    files: ['apps/web/**/*.{ts,tsx}'],
    extends: [
      reactHooks.configs.flat['recommended-latest'],
      reactRefresh.configs.vite,
      jsxA11y.flatConfigs.recommended,
    ],
    languageOptions: { globals: globals.browser },
  },

  {
    // The simulated API belongs to the tests: it must never reach the production bundle (ADR-0010).
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/**/*.test.{ts,tsx}', 'apps/web/src/test/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/test', '@/test/**', '**/test', '**/test/**'],
              message: 'Only test files may import src/test/ (it holds the MSW handlers)',
            },
            {
              group: ['msw', 'msw/*', 'eventsource'],
              message: 'msw and eventsource are for tests only',
            },
          ],
        },
      ],
    },
  },

  {
    // A route file exports its `Route`, not a component; the router plugin splits the component
    // out of it, so Fast Refresh does not depend on this file's exports.
    files: ['apps/web/src/routes/**/*.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },

  {
    // The shadcn primitives export their variant helpers (buttonVariants) next to the components.
    files: ['apps/web/src/shared/ui/primitives/**/*.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },

  {
    files: ['apps/**/*.{ts,tsx}', 'packages/**/*.{ts,tsx}'],
    plugins: { boundaries },
    settings: {
      'boundaries/elements': elements,
      'import/resolver': {
        typescript: {
          project: ['apps/*/tsconfig.json', 'packages/*/tsconfig.json'],
          noWarnOnMultipleProjects: true,
        },
        node: true,
      },
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        { default: 'allow', checkAllOrigins: true, policies: boundaryPolicies },
      ],
    },
  },

  prettier,
);
