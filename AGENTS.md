# LEX JURÍDICO — regras para quem mexe no código

Este resumo vale em toda sessão. O texto completo está em `docs/CONTRATO_LEX.md`, com a mesma numeração
de seções: abra a seção do assunto antes de mexer nele. O estado das 16 etapas está em
`docs/LEX_LISTA_MESTRA.md`.

**Missão:** levar o LEX que já existe até produto funcional, seguro, implantado e comercializável.
Não redesenhar, não criar um segundo LEX e não entregar outro plano no lugar do resultado.

**Conferir antes de abrir PR:** `npm ci && npm run verify`. Cenários de linguagem natural: `npm run eval:core`.

## Decisões do titular

- Entender como o sistema funciona antes de aplicar melhoria. Reparar sem danificar; antes de trocar uma trava, dizer o que fica no lugar dela.
- O LEX é agente vivo: conversa e resolve. Nada mecanizado.
- Mudança no processo: o LEX mostra o que vai mudar e só grava com a confirmação do titular.
- Mensagem ao cliente nasce da conversa com o titular e só sai com o OK dele. Nada de texto padrão.
- Entrar e recuperar a senha tem de ser simples como num site normal, testado como consumidor final. O usuário final não tem acesso ao Render.
- Cada escritório é separado. Escritórios nunca se misturam.
- O repositório fica privado. Gasto e plano pago são decisão do titular.

## 1. Regra de execução

Auditar → reproduzir → corrigir → testar → revisar → integrar → deploy → homologar → registrar evidência.

PR aberto, CI verde, merge, deploy, mock ou canal conectado não são conclusão. Resposta em texto do LEX
não é ação executada. Evidência atual prevalece sobre relatório antigo: não feche nem reabra pendência sem
verificar o código ou o ambiente.

## 1A. Disciplina de engenharia

- **Aviso legal** (fonte única: `lib/lex-aviso.js`): o LEX é um assistente jurídico e não substitui as funções do advogado (Lei 8.906/1994). Aparece embaixo da marca em toda tela, nos prompts do gestor e da recepção, no campo `aviso` de `/api/vivo/conversar` e no contrato de licença. Nada novo nasce sem ele.
- **A IA dirige:** entende, decide, chama as ferramentas (`lib/lex-tools.js`), lê antes de afirmar e pergunta quando há ambiguidade. O mesmo núcleo (`conversarLex`) atende app, WhatsApp e Telegram.
- **O código é o cinto**, dentro dos executores e nunca na frente da conversa: identidade, tenant/RLS, permissão, processo por ID, prazo, hash, idempotência, auditoria e recibo. A IA nunca é fonte de verdade para isso.
- **Só o humano pratica**, com a frase exata digitada por ele: protocolo, ciência em intimação, confirmação de prazo, envio de mensagem com posição do escritório e aprovação de negociação.
- `executeNaturalOfficeCommand` é ferramenta (`ordem_operacional`) e reserva quando a IA falha. Sem IA, o LEX diz isso com clareza e nunca fabrica sucesso.
- **Tamanho da mudança:** pequena (local, sem mudar comportamento) → testes afetados; média → teste de regressão + testes do módulo; grande (Core, autenticação, tenant/RLS, cobrança, PJe, migração, vários módulos, tela crítica) → suíte completa + avaliação + revisão adversarial. Se crescer no caminho, suba a classificação.
- **Todo bug deixa trava:** teste que falha antes da correção e passa depois. Na segunda ocorrência, vira validação ou regra do Core.
- Teste prova comportamento determinístico; eval prova linguagem natural. Um não substitui o outro, e nenhum substitui homologação real.
- **Alto risco** (autenticação, RLS, cobrança, PJe, prazos, documentos, migrações, Core): revisar como atacante — ID de outro escritório, replay, reinício, timeout, corrida. Falha é fechada.
- **Git:** nunca na `main`. Ramo próprio a partir da base remota atual, sem dividir ramo ou pasta com outra sessão. Antes de editar, veja se já há PR do mesmo problema.
- **Migração:** backup, contagem afetada e volta atrás antes; comparação antes/depois ao fim.
- **Estados:** DONE, DONE_WITH_CONCERNS, BLOCKED, NEEDS_CONTEXT. Nunca "parcialmente concluído".

## 2. Não reconstruir o que já existe

Procure a implementação atual antes de criar módulo. Não crie coordenador, recepção, WhatsApp ou Telegram
paralelos para contornar defeito.

## 3. Pente-fino do GitHub

PR antigo: comparar com a `main` atual, aproveitar só o que ainda vale e fechar o que foi substituído.
`bot.js` e `index.html` recebem edição cirúrgica, nunca troca do arquivo inteiro.

## 4. Lista-mestra

`docs/LEX_LISTA_MESTRA.md` é o checklist obrigatório. Novo ✅ só com evidência rastreável.

## 5. Um único LEX

App, WhatsApp e Telegram são três portas do mesmo Core. O usuário não escolhe IA nem decora comando.
Pessoa ou processo ambíguo: perguntar, nunca pegar o primeiro. "Vou preparar" sem criar a tarefa é falha.

## 6. WhatsApp e Telegram

Os canais já existem: não recriar Evolution, instância ou Telegram, nem trocar webhook sem evidência. Só
peça QR, token ou credencial com prova de que se perdeu ou ficou inválido.

## 7. Interface

Celular, tablet e desktop. Nenhuma tela promete função inexistente: sem botão morto, texto quebrado,
carregamento infinito, sucesso falso ou dado divergente. "Precisa de você" diz quem, o quê, por quê e qual
ação, com botão que funciona.

## 8. Estado do SaaS

Não liberado para vários escritórios até o §9 passar em banco real. RLS, guarda de isolamento e cadastro de
escritório já existem; não refazer. Ver `docs/SAAS_ISOLAMENTO.md`.

## 9. Teste obrigatório de isolamento

Dois escritórios sintéticos, A contra B e B contra A, mesmo com IDs válidos do outro. Qualquer acesso
cruzado bloqueia a venda. Roteiro: `docs/HOMOLOGACAO_MULTI_ESCRITORIO.md`.

## 10. Migração do escritório atual

Ele vira o primeiro tenant, sem perder nada, com backup e volta atrás.

## 11. Canais por escritório

Evolution, WhatsApp, Telegram, cota de IA, PJe e credenciais isolados por escritório.

## 12. Cobrança da licença

Provedor: **Mercado Pago**. É a cobrança do escritório pelo software e nunca se mistura com honorários,
cliente do processo ou valores da causa.

## 13. Adapter Mercado Pago

`lib/billing-mercadopago.js`, `lib/billing-routes.js` e `lib/license-policy.js`. O webhook valida a
assinatura e confirma o recurso na API; o corpo recebido não é fonte de verdade.

## 14. Eventos de cobrança

`external_reference` identifica o `escritorio_id`. Evento sem escritório válido não altera nada; evento de A
nunca altera B.

## 15. Cobrança não está homologada

Teste unitário não basta: faltam sandbox e webhook reais e as provas do contrato (duplicado, falsificado,
fora de ordem, replay).

## 16. Política de licença

Inadimplência nunca apaga autos, documentos ou histórico, nem corta de repente atividade jurídica crítica.

## 17. Não ligar a cobrança antes da hora

`LEX_LICENSE_GATE` fica em 0 até o tenant real. Sem `if(status…)` espalhado: tudo passa pela política central.

## 18. PJe, Datajud e DJEN

Não simular integração. Guardar fonte, horário, evidência, frescor, resultado e erro. Prazo não nasce da IA.
Consulta não é protocolo; protocolo exige autorização humana e recibo oficial.

## 19. Documentos

Escritório, processo, versão, hash, MIME, origem e armazenamento durável. Nunca apagar a única cópia.

## 20. Segurança e dados no Git

Nenhum segredo nem dado do escritório no produto. Credencial exposta: remover, trocar e avaliar o histórico.
Não afirmar vazamento sem evidência.

## 21. Operação comercial

Antes de dizer "pronto para vender", cumprir a lista do contrato.

## 22. PRs

Poucos e coerentes. Merge só com CI verde, diff revisado, revisão resolvida e autorização. O CodeRabbit não
revisa mais sozinho: acione pelo comentário do PR e passe o diff pelo `code-reviewer`. Depois: deploy → homologação.

## 23. Quando parar para o titular

Só para login, 2FA, QR ou credencial que falte, gasto, ação externa sensível ou homologação física. Peça UMA
ação objetiva e continue o resto. Decisão técnica se resolve examinando código, testes e infraestrutura.

## 24. Critério final

O LEX só é declarado PRONTO com todos os itens do §24 do contrato comprovados.

## Método — Agent Skills

Pacote em `.claude/` (índice: `.claude/AGENT-SKILLS.md`). Este arquivo prevalece sobre o pacote.

- Mudança média ou grande: `/spec` → `/plan` → `/build` → `/test` → `/review` → `/ship`. Mudança pequena segue o §1A.
- Autenticação, chaves, webhooks, isolamento ou dado de cliente: skill `security-and-hardening` e subagente `security-auditor` antes do PR.
- Remover código legado: `deprecation-and-migration`. Algo quebrou: `debugging-and-error-recovery`, reproduzindo antes de corrigir.
