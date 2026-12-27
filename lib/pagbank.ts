import { createPublicKey, verify as cryptoVerify, type KeyObject } from 'node:crypto';
import type { Plan } from './plans';

/**
 * ADAPTADOR ÚNICO do PagBank (Checkout hospedado). Todo contrato externo vive aqui.
 *
 * Fontes oficiais consultadas:
 *  - https://developer.pagbank.com.br/reference/criar-checkout        (POST /checkouts)
 *  - https://developer.pagbank.com.br/docs/checkout
 *  - https://developer.pagbank.com.br/reference/consultar-checkout    (GET /checkouts/{id})
 *  - https://developer.pagbank.com.br/reference/consultar-pedido      (GET /orders/{id})
 *  - https://developer.pagbank.com.br/reference/webhooks
 *  - https://developer.pagbank.com.br/reference/confirmar-autenticidade-da-notificacao
 *  - https://developer.pagbank.com.br/docs/ambientes-disponiveis
 *
 * Pontos que a documentação NÃO confirma estão marcados "VALIDAR NO SANDBOX".
 * Token e corpo de resposta do PSP nunca vão para log nem para a resposta ao cliente.
 */

export type PagBankErrorCode =
  | 'PSP_NOT_CONFIGURED'
  | 'PSP_TIMEOUT'
  | 'PSP_AUTH'
  | 'PSP_REJECTED'
  | 'PSP_UNAVAILABLE'
  | 'PSP_BAD_RESPONSE';

export class PagBankError extends Error {
  constructor(public readonly code: PagBankErrorCode, public readonly httpStatus?: number) {
    super(code); // mensagem = só o código; nada do corpo do PSP
    this.name = 'PagBankError';
  }
}

const TIMEOUT_MS = 10_000;
const SANDBOX_BASE = 'https://sandbox.api.pagseguro.com';
const PRODUCTION_BASE = 'https://api.pagseguro.com';
const ID_RE = /^[A-Za-z0-9_-]{4,80}$/;

/** true somente com PAGBANK_ENV exatamente 'production'. Fora disso (sandbox) pagamentos reais NÃO existem. */
export function isPaymentsProduction(): boolean {
  return process.env.PAGBANK_ENV === 'production';
}

/** Padrão seguro = sandbox. Produção só com PAGBANK_ENV === 'production' exatamente. */
export function pagBankBaseUrl(): string {
  return process.env.PAGBANK_ENV === 'production' ? PRODUCTION_BASE : SANDBOX_BASE;
}

function token(): string {
  const t = process.env.PAGBANK_TOKEN;
  if (!t) throw new PagBankError('PSP_NOT_CONFIGURED');
  return t;
}

async function request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<any> {
  const bearer = token();
  let res: Response;
  try {
    res = await fetch(`${pagBankBaseUrl()}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    console.error('pagbank: falha de rede', timedOut ? 'timeout' : 'rede');
    throw new PagBankError(timedOut ? 'PSP_TIMEOUT' : 'PSP_UNAVAILABLE');
  }
  if (res.status === 401 || res.status === 403) {
    console.error('pagbank: credencial recusada', res.status);
    throw new PagBankError('PSP_AUTH', res.status);
  }
  if (res.status >= 500) {
    console.error('pagbank: erro do PSP', res.status);
    throw new PagBankError('PSP_UNAVAILABLE', res.status);
  }
  if (!res.ok) {
    console.error('pagbank: pedido recusado', res.status);
    throw new PagBankError('PSP_REJECTED', res.status);
  }
  try {
    return await res.json();
  } catch {
    throw new PagBankError('PSP_BAD_RESPONSE', res.status);
  }
}

// ---------------------------------------------------------------- checkout

export interface CheckoutUrls {
  /** Para onde o PagBank devolve o cliente após o pagamento. */
  redirectUrl: string;
  /** Webhook público (https) que recebe as notificações. */
  notificationUrl: string;
}

export interface CheckoutResult {
  checkoutId: string;
  payUrl: string;
}

/**
 * Cria o checkout hospedado. O valor vem do catálogo do servidor (plan.priceCents, centavos inteiros).
 * CONFIRMADO NO SANDBOX (HTTP 201, status ACTIVE, customer_modifiable true):
 * - `customer` é OMITIDO e o POST é aceito (a doc só o exige com customer_modifiable=false);
 *   o cliente preenche os dados na página do PagBank.
 * - `payment_methods` lista cartão de crédito, cartão de débito e PIX de forma explícita. Formato confirmado
 *   no sandbox: array de OBJETOS `{type}` (HTTP 201, a resposta devolve a mesma lista); array de textos
 *   simples (`["PIX"]`) é recusado com HTTP 400. Quais meios aparecem de fato ao cliente ainda depende de
 *   o meio estar habilitado na conta PagBank (débito exige aprovação; PIX exige chave PIX).
 * - `payment_notification_urls` e `notification_urls` são ambos aceitos; enviamos o mesmo webhook
 *   nos dois (a doc não explica a diferença). O webhook é idempotente, então duplicatas são inofensivas.
 */
export async function createCheckout(input: {
  order: { reference_id: string };
  plan: Plan;
  urls: CheckoutUrls;
}): Promise<CheckoutResult> {
  const json = await request('POST', '/checkouts', {
    reference_id: input.order.reference_id,
    items: [
      {
        reference_id: input.plan.id,
        name: `CVFacil.NG - Plano ${input.plan.name}`,
        quantity: 1,
        unit_amount: input.plan.priceCents,
      },
    ],
    payment_methods: [{ type: 'CREDIT_CARD' }, { type: 'DEBIT_CARD' }, { type: 'PIX' }],
    redirect_url: input.urls.redirectUrl,
    return_url: input.urls.redirectUrl,
    payment_notification_urls: [input.urls.notificationUrl],
    notification_urls: [input.urls.notificationUrl],
  });

  const checkoutId = typeof json?.id === 'string' ? json.id : '';
  const pay = Array.isArray(json?.links) ? json.links.find((l: any) => l?.rel === 'PAY') : undefined;
  const payUrl = typeof pay?.href === 'string' ? pay.href : '';
  if (!ID_RE.test(checkoutId) || !isSafeHttpsUrl(payUrl)) throw new PagBankError('PSP_BAD_RESPONSE');
  // CONFIRMADO NO SANDBOX: o link PAY vem em https://pagamento.sandbox.pagbank.com.br/pagamento?code=...
  return { checkoutId, payUrl };
}

function isSafeHttpsUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.username && !u.password;
  } catch {
    return false;
  }
}

// ----------------------------------------------------------- notificações

const PUBLIC_KEY_TTL_MS = 60 * 60 * 1000;
const MAX_SIGNATURES = 5;
const publicKeyCache = new Map<string, { key: KeyObject; expiresAt: number }>();

/** Chave pública do webhook (SPKI em Base64), em cache por ambiente. Falha nunca é cacheada. */
async function webhookPublicKey(): Promise<KeyObject> {
  const base = pagBankBaseUrl();
  const hit = publicKeyCache.get(base);
  if (hit && hit.expiresAt > Date.now()) return hit.key;
  const json = await request('GET', '/public-keys?type=webhook');
  const b64 = typeof json?.public_key === 'string' ? json.public_key : '';
  if (!b64) throw new PagBankError('PSP_BAD_RESPONSE');
  const key = createPublicKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'spki' });
  publicKeyCache.set(base, { key, expiresAt: Date.now() + PUBLIC_KEY_TTL_MS });
  return key;
}

export function __resetPublicKeyCacheForTests(): void {
  publicKeyCache.clear();
}

/**
 * Autenticidade da notificação (header x-payload-signature): ECDSA P-256 + SHA-256 sobre o CORPO BRUTO em UTF-8,
 * assinatura Base64 em DER. O header pode trazer várias assinaturas separadas por vírgula (rotação de chave);
 * basta uma válida. Fonte: developer.pagbank.com.br/reference/validacao-de-autenticidade.
 * Qualquer falha (sem header, chave indisponível, assinatura inválida) devolve false, sem lançar exceção.
 */
export async function verifyPayloadSignature(rawBody: string, headerValue: string | null): Promise<boolean> {
  if (!headerValue || !process.env.PAGBANK_TOKEN) return false;
  const candidates = headerValue.split(',').map((s) => s.trim()).filter(Boolean).slice(0, MAX_SIGNATURES);
  if (candidates.length === 0) return false;
  let key: KeyObject;
  try {
    key = await webhookPublicKey();
  } catch (e) {
    console.error('pagbank: chave pública do webhook indisponível', e instanceof Error ? e.name : 'erro');
    return false;
  }
  const data = Buffer.from(rawBody, 'utf8');
  return candidates.some((sig) => isValidSignature(key, data, sig));
}

function isValidSignature(key: KeyObject, data: Buffer, sigBase64: string): boolean {
  try {
    return cryptoVerify('sha256', data, key, Buffer.from(sigBase64, 'base64'));
  } catch {
    return false;
  }
}

export interface PaymentFacts {
  /** reference_id do pedido DEVOLVIDO pela API do PagBank (não do corpo da notificação). */
  referenceId: string;
  paid: boolean;
  /** Soma em centavos das cobranças PAID, ou null se a API não informou valores. */
  paidAmountCents: number | null;
  /** true só quando o PagBank recusou a cobrança e nenhuma foi paga (pedido deve ir para `failed`). */
  declined?: true;
}

const MAX_CHECKOUT_ORDERS = 5;

/** Fatos de pagamento a partir de UM pedido (GET /orders/{id}). Formato CONFIRMADO NO SANDBOX. */
function factsFromOrder(json: any): PaymentFacts | null {
  const referenceId = typeof json?.reference_id === 'string' ? json.reference_id : '';
  const charges: any[] | null = Array.isArray(json?.charges) ? json.charges : null;
  if (!referenceId || !charges) return null;
  const paidCharges = charges.filter((c) => c && c.status === 'PAID');
  const amounts = paidCharges.map((c) => c?.amount?.value); // centavos inteiros (ex.: 1500)
  const known = amounts.length > 0 && amounts.every((v) => Number.isSafeInteger(v));
  const paid = paidCharges.length > 0;
  const declined = !paid && charges.some((c) => c?.status === 'DECLINED');
  return {
    referenceId,
    paid,
    paidAmountCents: known ? (amounts as number[]).reduce((sum, v) => sum + v, 0) : null,
    ...(declined ? { declined: true as const } : {}),
  };
}

/**
 * Reconsulta na API a partir do id citado. O corpo da notificação NUNCA é fonte da verdade: só indica
 * qual id consultar.
 * - ORDE_*: GET /orders/{id} -> reference_id e charges[].status === 'PAID' / charges[].amount.value (centavos).
 *   CONFIRMADO NO SANDBOX.
 * - CHEC_*: GET /checkouts/{id} -> `reference_id` (o nosso) e `orders: [{ id: 'ORDE_...' }]`. O checkout NÃO
 *   traz `charges` e continua ACTIVE mesmo depois de pago (CONFIRMADO NO SANDBOX); por isso cada pedido de
 *   `orders[]` (até 5) é consultado e as cobranças PAID são somadas. Checkout sem `orders[]` (não pago) -> null.
 *   Só entram na soma pedidos cujo reference_id é o do checkout.
 */
export async function resolvePaymentFacts(notificationId: unknown): Promise<PaymentFacts | null> {
  if (typeof notificationId !== 'string' || !ID_RE.test(notificationId)) return null;

  if (!notificationId.startsWith('CHEC_')) {
    return factsFromOrder(await request('GET', `/orders/${encodeURIComponent(notificationId)}`));
  }

  const checkout = await request('GET', `/checkouts/${encodeURIComponent(notificationId)}`);
  const referenceId = typeof checkout?.reference_id === 'string' ? checkout.reference_id : '';
  const orderIds: string[] = Array.isArray(checkout?.orders)
    ? checkout.orders
        .map((o: any) => (typeof o?.id === 'string' ? o.id : ''))
        .filter((id: string) => /^ORDE_[A-Za-z0-9-]{4,70}$/.test(id))
        .slice(0, MAX_CHECKOUT_ORDERS)
    : [];
  if (!referenceId || orderIds.length === 0) return null;

  let paid = false;
  let total = 0;
  let allKnown = true;
  let considered = 0;
  let anyDeclined = false;
  for (const id of orderIds) {
    const facts = factsFromOrder(await request('GET', `/orders/${encodeURIComponent(id)}`));
    if (!facts || facts.referenceId !== referenceId) continue;
    considered += 1;
    if (!facts.paid) {
      if (facts.declined) anyDeclined = true;
      continue;
    }
    paid = true;
    if (facts.paidAmountCents === null) allKnown = false;
    else total += facts.paidAmountCents;
  }
  if (considered === 0) return null;
  return {
    referenceId,
    paid,
    paidAmountCents: paid && allKnown ? total : null,
    ...(!paid && anyDeclined ? { declined: true as const } : {}),
  };
}

