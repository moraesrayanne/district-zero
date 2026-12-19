// Dependabot writes "Bump ..." with a capital letter and offers no option to change it, so its
// titles would always fail subject-case. Only the exact shape of its titles is skipped.
export const DEPENDABOT_TITLE = /^build\(deps(-dev)?\): Bump /;

export default {
  extends: ['@commitlint/config-conventional'],
  ignores: [(message) => DEPENDABOT_TITLE.test(message)],
  rules: {
    'type-enum': [
      2,
      'always',
      [
        'feat',
        'fix',
        'docs',
        'chore',
        'refactor',
        'test',
        'ci',
        'build',
        'style',
        'perf',
        'revert',
      ],
    ],
  },
};
