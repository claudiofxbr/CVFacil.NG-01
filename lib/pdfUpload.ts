/**
 * Valida o PDF enviado em base64 ANTES de qualquer chamada à IA externa.
 * Limite e assinatura são conferidos no servidor; o cliente também limita, mas isso não basta.
 */
export const MAX_PDF_BYTES = 15 * 1024 * 1024;

const DATA_URL_PREFIX = /^data:application\/pdf;base64,/;
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
// O cabeçalho %PDF- deve aparecer cedo; a especificação aceita algum lixo antes dele.
const HEADER_SCAN_BYTES = 1024;

export type PdfUploadResult =
  | { ok: true; base64: string }
  | { ok: false; status: 400 | 413; code: 'PDF_INVALID' | 'PDF_TOO_LARGE'; error: string };

const invalid = (): PdfUploadResult => ({
  ok: false, status: 400, code: 'PDF_INVALID', error: 'O arquivo enviado não é um PDF válido.',
});

export function validatePdfBase64(raw: unknown): PdfUploadResult {
  if (typeof raw !== 'string' || raw.length === 0) return invalid();

  const base64 = raw.replace(DATA_URL_PREFIX, '');
  // Tamanho decodificado = len * 3 / 4; rejeita antes de decodificar para não alocar memória à toa.
  if (base64.length > Math.ceil(MAX_PDF_BYTES / 3) * 4) {
    return { ok: false, status: 413, code: 'PDF_TOO_LARGE', error: 'O PDF excede o limite de 15 MB.' };
  }
  if (base64.length % 4 !== 0 || !BASE64_RE.test(base64)) return invalid();

  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > MAX_PDF_BYTES) {
    return { ok: false, status: 413, code: 'PDF_TOO_LARGE', error: 'O PDF excede o limite de 15 MB.' };
  }
  const head = bytes.subarray(0, HEADER_SCAN_BYTES).toString('latin1');
  if (!head.includes('%PDF-')) return invalid();

  return { ok: true, base64 };
}
