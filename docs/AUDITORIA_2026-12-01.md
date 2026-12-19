# Auditoria do LEX — 01/12/2026

Seis revisões independentes, somente leitura, sobre a `main` no commit `2038d14`:
arquitetura, segurança e LGPD, testes, custo e desempenho, experiência de uso e falhas
silenciosas. Os achados críticos e altos foram conferidos no código antes de entrar aqui.
Produção conferida no Render e no Supabase, também só por leitura.

**Diagnóstico:** o código compila e a suíte passa (1.179 testes em `2038d14`). Não há função
inexistente, botão morto nem texto quebrado. O "não funciona" vem de outras quatro fontes:
1. o sistema diz que fez quando não fez (sucesso falso);
2. há falhas silenciosas, em que o erro vira lista vazia, configuração padrão ou "ok";
3. faltam travas de autorização no servidor;
4. há problemas fora do código: o servidor do WhatsApp está parado, o banco ficou bloqueado
   em outubro e o servidor do LEX roda no plano grátis do Render.

## Produção (30/11 e 01/12)
- **Supabase:** saudável. 3.731 consultas atendidas em 24 h, sem 402. O bloqueio de 18/10 foi superado.
- **lex-juridico (Render):** ligado, com cerca de 80 MB de memória. Nenhuma requisição registrada em 2 dias.
- **lex-evolution (WhatsApp):** nenhum log, nenhuma requisição e nenhuma instância em 30 dias.
  Por isso o "Bom dia" e o radar da recepção falham a cada 10 ou 30 minutos.
- **Telegram:** quedas curtas (502 e tempo excedido em 01/12, 01h13 UTC), com nova tentativa automática.

## Corrigido no PR `fix/auditoria-lote-1`
| # | Achado | Correção | Prova |
|---|---|---|---|
| 1 | "Feito." ou "Recebi a ordem" sem nada executado (laço de ferramentas esgotado ou resposta vazia) | resposta honesta; ferramenta não executada deixa de constar como usada | `test/auditoria-sucesso-falso.test.js` |
| 2 | o app gravava a cópia velha por cima do banco depois de comandos do Telegram | baixa os processos pelo caminho normal de sincronização | `test/auditoria-sync-comandos.test.js` |
| 3 | tarefa parada na fila para sempre; recuperação só ao abrir a tela de Trabalho; erro engolido | recupera a fila esquecida, roda sozinha a cada 60 s e marca a falha com aviso | `test/auditoria-tarefa-parada.test.js` |
| 4 | banco oscilando na subida desligava o WhatsApp, apagava as OABs e zerava a lista de contas; envio falhava sem motivo | leitura distingue erro de "não existe"; carga com nova tentativa; motivo registrado em cada falha | `test/auditoria-config-whatsapp.test.js` |
| 5 | chat do app sem PJe e sem OAB; Enter não enviava | mesmas dependências nas três portas; Enter envia | `test/auditoria-portas-iguais.test.js` |

## Exige autorização do titular (autenticação e mensagem a cliente)
| Achado | Prova | O que entra no lugar |
|---|---|---|
| a IA envia mensagem a cliente sem o "pode" (`ordem_operacional` → `reply_contact`/`send_previous`) | `lib/lex-tools.js:201`, `lib/office-routes.js:175` | prévia com o texto exato, que só sai com o "pode" (mecanismo já existente em `andamento-conversa`) |
| a IA registra "distribuição confirmada; protocolo" | `lib/office-command.js` (distribute), `office-routes.js:239` | só a frase digitada pelo titular confirma, como já acontece com prazo e ciência |
| conta desativada continua admin via `/api/refresh-token` | `bot.js` (`gerarToken(perfil)` sem conta) | a renovação mantém a conta e recusa conta desativada |
| permissões da Secretária não são conferidas no servidor (memória, e-mail externo, OAB) | `PERMS` só em `bot.js:454-455` | as mesmas regras da tela aplicadas em cada rota |

## Depende do titular
- **Dados reais em repositório público:** celulares, nomes e números de processo em `test/`,
  `docs/`, `evals/` e `AGENTS.md`. Ações: tornar o repositório privado, autorizar a troca por
  dados sintéticos e decidir sobre o histórico. Existe uma cópia pública (fork) de 18/07/2026.
- **Servidor do WhatsApp (`lex-evolution`) parado há 30 dias:** abrir o painel do Render e conferir
  o serviço e a conexão do número. Pedir QR só se a sessão estiver comprovadamente perdida.
- **Teto de gasto de IA:** definir `LEX_IA_TETO_MENSAL_USD` e `LEX_IA_TETO_MODO=bloqueio` no Render.
- **Recesso trabalhista:** o regime `clt` usa o recesso do CPC (20/12 a 20/01). O advogado
  deve confirmar a norma antes de qualquer mudança.
- **Gravação de proposta:** decidido em 01/12 que vale "mostra e eu confirmo" (botão Aplicar no
  app e "sim" nos canais). Implementação no próximo lote.
- **Plano do Render:** o plano grátis dorme e reinicia, derruba sessões e atrasa avisos. É decisão de gasto.

## Próximos lotes (sem autorização especial)
- Intimação do PJe marcada como vista antes do aviso; lembrete de prazo que some; ciência dada sem registro.
- Três leitores aceitam prazo "confirmado" sem assinatura (`prazos-abertos`, `lex-tools`, baixa de prazo).
- Baixa de prazo do processo errado pelo caminho antigo dos canais (`_registrarCumprimento`).
- Minuta cortada (`max_tokens`) apresentada como pronta.
- Listas que param em 100 registros (`RecordStore.list`).
- Mensagem acima de 4.000 caracteres cortada e registrada como enviada.
- Mensagem do WhatsApp marcada como processada antes de ser processada.
- Chat do app desiste em 30 s e duplica a tarefa ao reenviar.
- `/health` responde "ok" sem banco e sem IA.
- Custo: o escritório inteiro fica numa linha só (`processos_cache`), baixada inteira em 22 pontos;
  todo nível de modelo usa Opus.
- `bot.js` fora do lint; não há teste que suba o servidor de verdade.
