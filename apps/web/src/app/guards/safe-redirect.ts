function isControlCharacter(character: string): boolean {
  const code = character.charCodeAt(0);
  return code <= 0x1f || code === 0x7f;
}

// Accepts only a path inside this app. "//host" and "/\host" are read by browsers as another
// site, so letting them through would send the person elsewhere after the login.
export function safeRedirect(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (!value.startsWith('/')) return undefined;
  if (value.startsWith('//') || value.startsWith('/\\')) return undefined;
  if ([...value].some(isControlCharacter)) return undefined;
  return value;
}
