# Roteiro de certificação — CVFacil.NG

Objetivo: decidir se o CVFacil.NG pode ser considerado em produção. Cada teste tem ID, passos, resultado esperado e campo de evidência. Um item só é **aprovado** com evidência registrada.

Critério geral: **GO** somente se todos os itens marcados como **[CRÍTICO]** passarem e não houver falha aberta de severidade alta. Qualquer falha em pagamento ou autenticação bloqueia o GO.

**Execução automatizada:** `node scripts/certificacao.mjs [baseUrl]` cobre os itens P-01, P-02, I-01, I-02, I-05, S-02, S-06, S-08, S-09, A-04 e G-14. Rodar antes de cada etapa e colar o relatório na seção 10. Os demais itens são manuais.

---

## 0. Pré-requisitos e ambiente

| ID | Verificação | Esperado | Evidência |
|----|-------------|----------|-----------|
| P-01 | `npm test` no repositório (CVFacil-staging) | 35 arquivos / 346 testes passando (ou número atual, sem falhas) | |
| P-02 | `npx tsc --noEmit` | sem erros | |
| P-03 | `npm run build` | build sem erro | |
| P-04 | Commit em `main` corresponde ao que está na VPS | SHA do deploy = SHA do `main` | |
| P-05 | `.env` da VPS: `PAGBANK_ENV` | valor explícito `sandbox` ou `production` (anotar qual) | |
| P-06 | `.env` da VPS: variáveis obrigatórias presentes (DATABASE_URL, JWT/sessão, PAGBANK_TOKEN, SMTP, GEMINI) | todas presentes, **sem exibir valores** | |
| P-07 | Banco de testes separado do banco de produção | testes de certificação não gravam em produção sem decisão explícita | |

Regra: nenhum valor de segredo é colado em chat, log ou planilha. Registrar só "presente/ausente".

---

## 1. Infraestrutura e disponibilidade [CRÍTICO]

| ID | Passo | Esperado | Evidência |
|----|-------|----------|-----------|
| I-01 | `GET https://cvfacil.xavierbr-vps.tech/` | 200 | |
| I-02 | `GET https://cvfacil.xavierbr-vps.tech/login` | 200 | |
| I-03 | `POST /api/auth/login` com credencial inválida (o projeto não tem rota de saúde; o deploy usa este mesmo critério) | 401 — prova que app e banco respondem | |
| I-04 | Certificado TLS válido e não expira em menos de 30 dias | certificado válido | |
| I-05 | HTTP redireciona para HTTPS | 301/308 para https | |
| I-06 | Container/PM2 `cvfacil-ng` reiniciando? (`pm2 status`, após 10 min) | sem restart loop | |
| I-07 | Recursos: RAM/swap da VPS (VPS compartilhada, 8 GB + swap 3 GB) | uso estável, sem swap contínuo | |

---

## 2. Cadastro, login e sessão

### 2.1 Cadastro — `POST /api/auth/register`

| ID | Caso | Esperado | Evidência |
|----|------|----------|-----------|
| A-01 [CRÍTICO] | Cadastro válido com e-mail novo | 200/201, usuário criado, sem senha em claro no banco | |
| A-02 | E-mail já cadastrado | erro claro, sem revelar outros dados | |
| A-03 | Senha fraca (abaixo do mínimo) | rejeitada com mensagem objetiva | |
| A-04 | Campos vazios / tipo errado (JSON inválido, número no lugar de string) | 400, sem stack trace | |
| A-05 | E-mail malformado | 400 | |
| A-06 | Mensagem de erro não expõe stack, SQL nem nome de tabela | verificado no corpo da resposta | |

### 2.2 Login — `POST /api/auth/login`

| ID | Caso | Esperado | Evidência |
|----|------|----------|-----------|
| A-07 [CRÍTICO] | Login com credenciais corretas | 200, cookie de sessão com `HttpOnly`, `Secure`, `SameSite` | |
| A-08 [CRÍTICO] | Senha errada | 401, mensagem genérica (não diz se o e-mail existe) | |
| A-09 | E-mail inexistente | mesma mensagem genérica do A-08 (sem enumeração) | |
| A-10 | Muitas tentativas erradas (rate limit) | bloqueio após o limite, com retorno 429 | |
| A-11 | Após bloqueio, login correto após janela de tempo | volta a funcionar | |

### 2.3 Sessão — `GET /api/auth/me`, `POST /api/auth/logout`

| ID | Caso | Esperado | Evidência |
|----|------|----------|-----------|
| A-13 | `/api/auth/me` sem cookie | 401 | |
| A-14 | `/api/auth/me` com cookie válido | 200 com dados do usuário, sem hash de senha | |
| A-15 [CRÍTICO] | Logout invalida a sessão | cookie reutilizado após logout retorna 401 | |
| A-16 | Rotas protegidas (`/dashboard`) sem login | redireciona para `/login` | |
| A-17 | Sessão expira conforme configuração | após o tempo, 401 | |

### 2.4 Recuperação de senha — `forgot-password` / `reset-password`

| ID | Caso | Esperado | Evidência |
|----|------|----------|-----------|
| A-18 [CRÍTICO] | Solicitar recuperação para e-mail cadastrado | e-mail recebido, link funcional | |
| A-19 | Solicitar para e-mail inexistente | mesma resposta genérica do cadastrado | |
| A-20 | Link usado uma vez não funciona de novo | 400/410 | |
| A-21 | Link expirado | recusado | |
| A-22 | Nova senha segue as regras do cadastro | aceita/recusa corretamente | |
| A-23 | Recuperação não é reenviada em excesso (rate limit) | limite aplicado | |

### 2.5 Perfil e senha — `profile`, `password`, `admin/users/reset-password`

| ID | Caso | Esperado | Evidência |
|----|------|----------|-----------|
| A-24 | Alterar nome/dados do perfil | persistido e refletido em `/me` | |
| A-25 | Alterar senha exige senha atual | sem senha atual, recusa | |
| A-26 | Usuário comum não acessa `admin/users/reset-password` | 403 | |

---

## 3. Currículos (Neon) — `api/neon/*` e `dashboard`

| ID | Caso | Esperado | Evidência |
|----|------|----------|-----------|
| C-01 [CRÍTICO] | Criar currículo no dashboard | aparece na lista após recarregar | |
| C-02 [CRÍTICO] | Editar e salvar | alterações persistidas no banco | |
| C-03 | Versionamento (`resume_versions`) | nova versão criada a cada salvamento relevante | |
| C-04 | Restaurar versão anterior | conteúdo volta ao da versão escolhida | |
| C-05 | Excluir currículo | removido da lista; sem efeito em outros usuários | |
| C-06 [CRÍTICO] | Isolamento entre usuários: usuário A não lê/edita currículo do B | 403/404 | |
| C-07 | `api/neon/setup` não roda sem autorização | recusa sem sessão | |
| C-08 | Importação de PDF (`import-pdf`, `import-pdf-v2`) com PDF válido | dados extraídos aparecem no editor | |
| C-09 | Importação com PDF corrompido ou não-PDF | erro claro, sem travar o servidor | |
| C-10 | PDF grande (limite de tamanho) | recusado acima do limite, com mensagem | |
| C-11 | Importação não inventa dados (regra do projeto: `import-never-fabricates`) | campos ausentes ficam vazios | |
| C-12 | IA do editor (`gemini/editor`) sem chave/cota | erro tratado, sem vazar detalhe interno | |
| C-13 | Exportação/visualização do currículo final | layout fiel ao modelo (ver teste de fidelidade) | |

---

## 4. Pagamentos PagBank [CRÍTICO — bloqueia GO se falhar]

Sempre executar **primeiro no sandbox**. Produção só depois de todos os itens do sandbox aprovados.

### 4.1 Configuração

| ID | Caso | Esperado | Evidência |
|----|------|----------|-----------|
| G-01 | `PAGBANK_ENV` explícito na VPS | `sandbox` ou `production` (qualquer outro valor cai em sandbox) | |
| G-02 | ~~Chave pública de webhook~~ **Removido (2026-12-24).** A validação ECDSA foi retirada: a documentação do PagBank não define chave pública para webhook (chaves públicas são para criptografia de cartão). | N/A | |
| G-03 | Token de produção só é usado com `PAGBANK_ENV=production` | confirmado por leitura da configuração | |

### 4.2 Checkout — `POST /api/payments/checkout`

| ID | Caso | Esperado | Evidência |
|----|------|----------|-----------|
| G-04 [CRÍTICO] | Compra do plano/produto com usuário logado | cria pedido e retorna URL/ID de checkout | |
| G-05 | Compra sem login | 401 | |
| G-06 | Valor enviado pelo cliente é ignorado: alterar preço no request | cobrança usa o preço do catálogo (`pricing-matches-catalog`) | |
| G-07 | Duplo clique em "pagar" | um único pedido ativo (sem cobrança dupla) | |
| G-08 | Plano/produto inválido | 400 | |

### 4.3 Pagamento e retorno — `payments/return`, `orders/[id]`

| ID | Caso | Esperado | Evidência |
|----|------|----------|-----------|
| G-09 [CRÍTICO] | Pagamento aprovado no sandbox (cartão e Pix de teste) | pedido vira `pago` e acesso é liberado | |
| G-10 | Pagamento recusado | pedido não libera acesso; mensagem clara | |
| G-11 | Pagamento pendente (Pix/boleto aguardando) | status pendente; não libera antes da confirmação | |
| G-12 | Usuário volta da página do PagBank antes do webhook | página consulta o status real, não assume pago | |
| G-13 | `orders/[id]` de outro usuário | 403/404 | |

### 4.4 Webhook — `api/payments/pagbank/webhook`

| ID | Caso | Esperado | Evidência |
|----|------|----------|-----------|
| G-14 [CRÍTICO] | Notificação com id candidato válido, pedido real | reconsultada na API; estado final vem da API; sem id candidato → 401 | |
| G-15 [CRÍTICO] | Notificação com assinatura **inválida** | não altera pedido; registra evento sem dados sensíveis | |
| G-16 | ~~Notificação com assinatura válida~~ **Removido** (ver G-02). Substituído por teste de reconsulta com pedido pago real no sandbox. | ver G-14 | |
| G-17 | Mesma notificação enviada 2x (idempotência) | processada uma vez (`webhook_events`) | |
| G-18 | Notificação de pedido inexistente | não cria pedido; sem erro 500 | |
| G-19 | Corpo JSON malformado | 400, sem derrubar o servidor | |
| G-20 | Excesso de notificações do mesmo IP | rate limit 30/min/IP ativo | |

### 4.5 Reconsulta e reconciliação

| ID | Caso | Esperado | Evidência |
|----|------|----------|-----------|
| G-22 | Pedido `pendente` que foi pago sem webhook chegar | reconciliação (`pagbank-reconcile`) atualiza o status | |
| G-23 | Reconciliação não libera pedido não pago | permanece pendente | |

### 4.6 Pendências de pagamento a resolver antes do GO

1. **Risco aceito (2026-12-24):** a proteção do webhook é a reconsulta à API do PagBank, sem validação de assinatura. A documentação oficial (`confirmar-autenticidade-da-notificacao`) usa o header `x-authenticity-token` (SHA-256 de `{token}-{corpo}`), não a chave ECDSA usada antes. Antes de qualquer nova validação, confirmar em notificações reais se esse header chega.
2. Confirmar `PAGBANK_ENV` na VPS (P-05).
3. Se for implementar a validação do `x-authenticity-token`, o token da conta vem do iBanking e entra só como variável de ambiente, nunca no chat.

### 4.7 Produção (somente após sandbox aprovado e decisão explícita)

| ID | Caso | Esperado | Evidência |
|----|------|----------|-----------|
| G-24 [CRÍTICO] | Pagamento real de valor mínimo, de um cartão/Pix próprio | pedido confirmado, acesso liberado | |
| G-25 | Estorno/cancelamento do pagamento de teste | estado coerente no sistema | |
| G-26 | Pedido de teste aparece no painel PagBank e no banco | conferência cruzada | |

Ao executar produção: avisar antes, registrar horário e ID do pedido, e combinar quem reverte.

---

## 5. Segurança [CRÍTICO]

| ID | Verificação | Esperado | Evidência |
|----|-------------|----------|-----------|
| S-01 | Nenhum segredo no código versionado | `tests/compliance/no-secrets-in-source` passa | |
| S-02 | Cabeçalhos de segurança (CSP, HSTS, X-Frame-Options, X-Content-Type-Options) | presentes | |
| S-03 | Injeção SQL em campos de busca/entrada | parametrizado; sem erro SQL na resposta | |
| S-04 | XSS em campos de currículo (`<script>`, `<img onerror>`) | texto escapado na tela | |
| S-05 | Upload: arquivo com extensão falsa (exe renomeado .pdf) | recusado | |
| S-06 | IDOR: alterar ID de currículo/pedido na URL | 403/404 | |
| S-07 | Mensagens de erro sem stack trace | verificado em todas as rotas testadas | |
| S-08 | Dependências: `npm audit` sem vulnerabilidade alta/crítica em aberto | registrar resultado | |
| S-09 | `Next.js` na versão corrigida (15.5.31 ou superior) | versão confirmada em `package.json` | |
| S-10 | Brute force em `login` e `forgot-password` | bloqueado (ver A-10, A-23) | |
| S-11 | Cookies de sessão não acessíveis via `document.cookie` | `HttpOnly` confirmado | |

---

## 6. Funcional de interface [CRÍTICO nos fluxos principais]

| ID | Fluxo | Esperado | Evidência |
|----|-------|----------|-----------|
| U-01 | Navegação completa desktop (Chrome) | sem erro de console crítico | |
| U-02 | Navegação em celular (375 px) | layout utilizável, sem sobreposição | |
| U-03 | Modo escuro/claro, se existir | legível nos dois | |
| U-04 | Mensagens de erro e sucesso são claras (sem jargão técnico) | conferido | |
| U-05 | Textos de interface sem termos em inglês não traduzidos | `ui-texts` passa | |
| U-06 | Formulário de login: autocomplete correto | `login-autocomplete` passa | |

---

## 7. Não funcional

| ID | Verificação | Esperado | Evidência |
|----|-------------|----------|-----------|
| N-01 | Tempo de resposta de `/login` e `/dashboard` (p95, 20 requisições) | até 1 s em condição normal | |
| N-02 | Carga leve: 20 usuários simultâneos navegando por 5 min | sem erro 5xx, sem reinício do processo | |
| N-03 | Logs sem dados pessoais (e-mail, CPF, senha, token) | verificado com `pm2 logs` | |
| N-04 | Rotação/limpeza de logs configurada | registrada | |
| N-05 | Backup do banco Neon configurado e testado (restaurar em banco separado) | restauração bem-sucedida | |

---

## 8. Deploy e rollback [CRÍTICO]

| ID | Verificação | Esperado | Evidência |
|----|-------------|----------|-----------|
| D-01 | Deploy automático a partir de `main` (GitHub Actions) | pipeline verde | |
| D-02 | Rollback: versão anterior pode ser restaurada em menos de 10 min | procedimento escrito e testado | |
| D-03 | Deploy não sobrescreve o `.env` sem backup | backup em `/root/backup-...` antes de cada deploy | |
| D-04 | Monitoramento: alerta se `/login` cair | configurado | |

Observação: o job de deploy falhou uma vez por timeout SSH do runner. Documentar o procedimento de reexecução (`gh run rerun --failed`).

---

## 9. Testes de regressão

Os itens P-01 e P-02 do módulo 0 e a verificação de build são cobertos por `npm test`, `npx tsc --noEmit` e `npm run build`. Rodar os três antes de cada deploy e anotar a data e o total de testes. Não há uma seção separada para isso.

---

## 10. Registro de evidências e decisão

Para cada item: data, responsável, resultado (`aprovado`/`reprovado`/`não aplicável`) e link ou print. Reprovação de item [CRÍTICO] = **NO-GO** até correção e reteste do item.

Rodada de 27/12/2026 (produção em `5658b21` + PR #23 mergeado em `f6ed0ad`).

| Seção | Itens | Aprovados | Reprovados | Pendentes | Bloqueantes abertos |
|-------|-------|-----------|------------|-----------|---------------------|
| 0 Pré-requisitos | 7 | 5 (P-01 a P-05) | 0 | 2 (P-06: critério a corrigir; P-07) | 0 |
| 1 Infraestrutura | 7 | 7 | 0 | 0 | 0 |
| 2 Autenticação | 25 | 14 (A-02, A-03, A-04, A-05, A-06, A-08*, A-09, A-10*, A-13, A-14, A-15, A-16†, A-19, A-26) | 0 | 11 (A-01, A-07‡, A-11, A-17, A-18, A-20 a A-25) | A-01, A-07, A-18 |
| 3 Currículos | 13 | 11 (C-01 a C-11§) | 0 | 2 (C-12, C-13) | 0 |
| 4 Pagamentos | 26 | 15 (G-01, G-04, G-05, G-07 a G-11, G-13 a G-15, G-17, G-18, G-22, G-23) | 1 (G-19: retorna 401, roteiro esperava 400; sem derrubar o servidor) | 7 (G-03, G-06, G-12, G-20, G-24 a G-26) | G-24 (decisão de produção) |
| 5 Segurança | 11 | 11 (S-01 a S-11) | 0 | 0 | 0 |
| 6 Interface | 6 | 4 (U-01, U-02, U-05, U-06) | 0 | 2 (U-03, U-04) | 0 |
| 7 Não funcional | 5 | 3 (N-01, N-02, N-03*) | 1 (N-04) | 1 (N-05) | 0 |
| 8 Deploy | 4 | 1 (D-01) | 2 (D-03, D-04) | 1 (D-02) | D-02 |

\* A-08, A-10 e S-10: resultado relatado pelo responsável ("o bloqueio está funcionando"), não testado nesta rodada. N-03: amostra de 219 linhas de log.
§ C-09: aprovado para entrada que não é PDF (HTTP 400, `PDF_INVALID`, após PR #24). PDF com cabeçalho `%PDF-` mas conteúdo corrompido ainda segue para a IA; não testado nesta rodada.
§ C-11: resposta de PDF com um único campo preenchido não inventou experiência nem formação; o resumo veio como `N/A` (teste pré-PR #24) e, após o deploy, o PDF válido de teste voltou `Não informado` sem invenção.
Correção aplicada em PR #24 (`fix/import-pdf-validacao`, mergeado em `e37ccb0`, deploy com sucesso): `/api/gemini/import-pdf` e `/import-pdf-v2` validam `%PDF-` nos primeiros 1 KB e limite de 15 MB no servidor (`lib/pdfUpload.ts`). Verificado em produção: executável renomeado → 400 `PDF_INVALID`; payload de 21 MB → 413 `PDF_TOO_LARGE`; PDF válido → 200. Fecha S-05 e C-10.
† A-16: sem sessão, `/dashboard` não redireciona para `/login`: exibe o formulário de login na mesma URL e não mostra dados do usuário. Divergência de critério, a decidir.
‡ A-07: flags de cookie (`HttpOnly`, `Secure` em produção, `SameSite=lax`) confirmadas no código (`lib/session.ts`), mas não inspecionadas no `Set-Cookie` de um login real.

Rodada complementar de 27/12/2026 (após a rodada acima):
- C-01 a C-05 e C-07: currículo de teste "AUDITORIA TESTE CVF" criado, editado (2 versões), restaurado para a versão anterior e movido para a lixeira. Excluído definitivamente em 29/12/2026, junto com dois currículos de teste de XSS (três itens no total, todos criados pela auditoria). Lixeira ficou vazia.
- A-15: logout retornou 200, `/api/auth/me` passou a 401, e a sessão ficou revogada no banco.
- N-02: 20 usuários simultâneos por 5 minutos em `/login` e `/dashboard`: 4.744 requisições, todas 200, p95 de 0,44 s, máximo de 0,54 s. O app não reiniciou durante o teste.
- G-18 e G-19 foram registrados na rodada anterior; A-09 foi comprovado pelo código e pela resposta com e-mail inexistente.

Evidências principais:
- Automáticas: `npm test` 35 arquivos / 349 testes; `tsc` e build OK; `npm audit` 0 vulnerabilidades altas; `certificacao.mjs` 21/21.
- Pagamento: pedido `8bb6465b-…` pago com cartão (G-09); pedido `171474aa-…` recusado no PagBank virou `failed` após o PR #23 (G-10); pedido `23e111b2-…` pago via Pix no sandbox (G-11).
- Isolamento: pedido de outra conta retorna 404 (G-13); currículo da Patricia reatribuído no banco e visível só para ela (C-06).
- Reprovados: rotação de logs do `cvfacil-ng` não configurada (N-04); sem alerta de `/login` (D-04); backup de `.env` anterior ao deploy de 26/12 não encontrado (D-03).
- Configuração alterada em teste: `SANDBOX_TESTER_EMAILS` na VPS passou a incluir a Patricia, com backup em `.env.bak-pre-tester-20261227135152`. Pendente de reversão.

Atualização de 29/12/2026: bloqueantes restantes são A-01, A-18 (Autenticação, exigem e-mail de teste que o responsável controle) e G-24 (pagamento de valor mínimo em produção, sem confirmação de valor, conta e reversão). S-05 e C-10 fechados; C-12 e C-13 seguem pendentes.

Continuação de 29/12/2026 (verificações sem novas ações em produção):
- A-07: aprovado. `Set-Cookie` da resposta de logout traz `HttpOnly; Secure; SameSite=lax` (mesmas opções do login, `lib/session.ts`).
- A-17: parcial. TTL de sessão é 7 dias (`SESSION_TTL_SECONDS`) e a consulta exige `expires_at > now()`. Expiração real não foi esperada no tempo.
- G-03: aprovado. Produção está com `PAGBANK_ENV=sandbox`, então não há token de produção em uso. Consequência: pagamento real (G-24) exige trocar essa variável, decisão a tomar com o responsável.
- G-06: aprovado por código. `POST /api/payments/checkout` aceita só `planId` e lê o preço de `lib/plans.ts`; campos extras são ignorados.
- G-12: aprovado por código. A página de retorno consulta o estado real do pedido (`fetchOrderState`) e não assume pagamento.
- G-20: aprovado por código. Webhook limita 30/min por IP (`hitExceeds`).
- C-12: reprovado (não crítico). Sem `GEMINI_API_KEY` o editor responde 500 com "GEMINI_API_KEY não configurada no servidor", o que expõe nome interno de configuração. Correção pendente.
- U-03: a verificar visualmente. Há tema claro/escuro em `Dashboard`, `ResumeEditor` e `ResumePreview`.
- Pendentes que exigem ação do responsável: A-01, A-18, A-20 a A-23 (e-mail de teste e cadastro), A-24 e A-25 (alteração de dados da conta), G-24, G-25, G-26 (pagamento real e estorno), N-05 (backup Neon, verificação no console), D-02 (teste de rollback em produção).

Decisão final: [ ] GO  [X] NO-GO   Data: 27/12/2026 (atualizada em 29/12/2026)   Responsável: Claudio
