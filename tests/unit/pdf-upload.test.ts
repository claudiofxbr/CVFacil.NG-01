import { describe, it, expect } from 'vitest';
import { validatePdfBase64, MAX_PDF_BYTES } from '../../lib/pdfUpload';

const b64 = (s: string) => Buffer.from(s, 'latin1').toString('base64');
const PDF = b64('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF');

describe('validatePdfBase64 (S-05, C-10)', () => {
  it('aceita PDF válido em base64 puro', () => {
    expect(validatePdfBase64(PDF)).toEqual({ ok: true, base64: PDF });
  });

  it('aceita o prefixo data:application/pdf;base64, e devolve só o conteúdo', () => {
    expect(validatePdfBase64(`data:application/pdf;base64,${PDF}`)).toEqual({ ok: true, base64: PDF });
  });

  it('rejeita executável renomeado para PDF (cabeçalho MZ, sem %PDF-)', () => {
    expect(validatePdfBase64(b64('MZ\x90\x00\x03\x00\x00\x00'))).toMatchObject({ ok: false, status: 400, code: 'PDF_INVALID' });
  });

  it('rejeita texto qualquer', () => {
    expect(validatePdfBase64(b64('isto nao e um pdf'))).toMatchObject({ ok: false, code: 'PDF_INVALID' });
  });

  it('aceita %PDF- após algum lixo inicial (até 1 KB), como a especificação permite', () => {
    expect(validatePdfBase64(b64(`${'x'.repeat(200)}%PDF-1.7`))).toMatchObject({ ok: true });
  });

  it('rejeita %PDF- só depois de 1 KB', () => {
    expect(validatePdfBase64(b64(`${'x'.repeat(2000)}%PDF-1.7`))).toMatchObject({ ok: false, code: 'PDF_INVALID' });
  });

  it('rejeita vazio, não-string e base64 malformado', () => {
    expect(validatePdfBase64('')).toMatchObject({ ok: false, code: 'PDF_INVALID' });
    expect(validatePdfBase64(123)).toMatchObject({ ok: false, code: 'PDF_INVALID' });
    expect(validatePdfBase64('%%%not-base64%%%')).toMatchObject({ ok: false, code: 'PDF_INVALID' });
  });

  it('rejeita acima de 15 MB com 413 e código PDF_TOO_LARGE', () => {
    const tooBig = 'A'.repeat(Math.ceil(MAX_PDF_BYTES / 3) * 4 + 4);
    expect(validatePdfBase64(tooBig)).toMatchObject({ ok: false, status: 413, code: 'PDF_TOO_LARGE' });
  });
});
