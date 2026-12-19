import { type Prompter } from './prompt';

// A prompter with the answers decided by the test; `questions` keeps what was asked.
export function createScriptedPrompter(
  options: { interactive?: boolean; answer?: boolean } = {},
): Prompter & { questions: string[] } {
  const { interactive = false, answer = false } = options;
  const questions: string[] = [];
  return {
    interactive,
    questions,
    confirm: (question) => {
      questions.push(question);
      return Promise.resolve(answer);
    },
  };
}
