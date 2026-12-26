import { NextResponse } from 'next/server';
import { createHash, randomUUID } from 'node:crypto';
import { resolvePaymentFacts } from '../../../../../lib/pagbank';
import { getOrderByReference, getOrderOwnerEmail, isEventProcessed, recordEvent } from '../../../../../lib/orders';
import { emailMayUseSandboxPayments, releaseIfConfirmed } from '../../../../../lib/paymentRelease';
import { clientIp } from '../../../../../lib/authRateLimit';
import { hitExceeds } from '../../../../../lib/rateLimit';

export const dynamic = 'force-dynamic';

const MAX_BODY_CHARS = 200_000;
const CANDIDATE_ID_RE = /^(ORDE|CHEC)_[A-Za-z0-9-]{4,70}$/;

/**
 * Notificações do PagBank.
 *
 * Nenhuma notificação é confiada pelo corpo. A barreira é a reconsulta à API do PagBank: só o id candidato
 * (ORDE_/CHEC_) do corpo é usado, e o estado do pagamento vem da API. Limite por IP (30/min). Evento só é
 * registrado quando algo foi efetivamente decidido, para que um corpo repetido por terceiros não "queime" a
 * deduplicação de uma notificação legítima. Sem id candidato: 401.
 *
 * A validação de assinatura ECDSA (x-payload-signature) foi removida: a chave pública usada dependia de uma
 * rota não documentada para webhook (ver ROTEIRO-CERTIFICACAO.md, G-02).
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > MAX_BODY_CHARS) return NextResponse.json({ error: 'PAYLOAD_TOO_LARGE' }, { status: 413 });

  let body: any = null;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }

  const candidate = typeof body?.id === 'string' && CANDIDATE_ID_RE.test(body.id) ? body.id : null;
  if (!candidate) return NextResponse.json({ error: 'INVALID_SIGNATURE' }, { status: 401 });
  if (await hitExceeds(`pagbank-webhook:${clientIp(req)}`, 30, 60_000)) {
    return NextResponse.json({ error: 'TOO_MANY_REQUESTS' }, { status: 429, headers: { 'Retry-After': '60' } });
  }
  console.info('pagbank webhook: recebido', JSON.stringify({ hasCandidate: true, bodyLength: raw.length }));

  const originHeader = (req.headers.get('x-product-origin') || '').toUpperCase();
  const origin = originHeader === 'ORDER' || originHeader === 'CHECKOUT' ? originHeader : 'UNKNOWN';
  const eventId = `${origin}:${createHash('sha256').update(raw).digest('hex')}`;

  try {
    if (await isEventProcessed(eventId)) return NextResponse.json({ ok: true, duplicate: true });

    const facts = await resolvePaymentFacts(candidate);
    if (!facts) return NextResponse.json({ ok: true, ignored: true }); // não resolvível: nada é liberado

    const order = await getOrderByReference(facts.referenceId);
    if (!order) return NextResponse.json({ ok: true, ignored: true });

    const outcome = await releaseIfConfirmed(order, facts, async () => emailMayUseSandboxPayments(await getOrderOwnerEmail(order.user_id)));
    if (outcome === 'mismatch') console.error('pagbank webhook: referência ou valor divergente do pedido', order.id);
    if (outcome === 'blocked') console.error('pagbank webhook: plano não concedido fora de produção (dono não é admin nem testador)', order.id);

    if (outcome === 'granted' || outcome === 'already' || outcome === 'blocked') await recordEvent(randomUUID(), eventId, order.id);
    return NextResponse.json({ ok: true, ...(outcome === 'mismatch' || outcome === 'blocked' ? { ignored: true } : {}) });
  } catch (e) {
    console.error('pagbank webhook falhou:', e instanceof Error ? e.name : 'erro');
    return NextResponse.json({ error: 'TEMPORARY_FAILURE' }, { status: 503 });
  }
}
