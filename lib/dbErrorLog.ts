/** Mensagem do erro para log de diagnóstico: sem e-mails (PII) e com tamanho limitado. */
export function describeDbError(e: unknown): string {
  if (!(e instanceof Error)) return 'erro';
  return e.message.replace(/\S+@\S+/g, '<email>').slice(0, 300);
}
