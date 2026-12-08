// "ABCDEFGHIJKLMNOP" as "ABCD EFGH IJKL MNOP": easier to read and to type.
export function groupKey(secret: string): string {
  return secret.replace(/(.{4})(?=.)/g, '$1 ');
}
