/** True when `persona` is a relative file path (.md/.txt, one line) rather than inline text. */
export function isPersonaPath(s: string): boolean {
  return /\.(md|txt)$/i.test(s.trim()) && !/[\r\n]/.test(s);
}
