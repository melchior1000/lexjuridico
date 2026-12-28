# LEX | Entrega ao Claude Code • 27/12/2026

Prioridade do escritório — toda publicação identificada deve ser apresentada ao advogado, inclusive se chegar tarde, vier sem texto ou se o bot estiver sem IA. Tratar envio ao provedor, leitura humana e confirmação do prazo como três fatos distintos.

## Situação e integração

Base de referência melchior1000/lexjuridico em 5e905cbdc84d1ad307b4fe082d6f29f297c2e476. São patches para revisão. Esta branch só entrega arquivos, sem ativar produção. Não substitua arquivos inteiros nem faça merge desta pasta como se isso instalasse a correção. Confira AGENTS.md, main, PRs de atualização de versão no celular (#219), Conversas (#213) e segurança (#179) antes de aplicar. Mantenha o trabalho concorrente. Se já houver correção equivalente, aproveite só as diferenças e os testes.

Na raiz de um checkout atualizado, com árvore limpa, indique em PACOTE o caminho absoluto da pasta extraída. Se preferir obter a pasta pelo GitHub, use git archive conforme abaixo. Use branches de integração separadas. Os patches 01 e 03 formam a correção prioritária. O 02 pode esperar revisão de segurança independente.

```sh
set -eu
git fetch origin main revisao-claude/lex-avisos-2712
PACOTE=$(mktemp -d)
git archive origin/revisao-claude/lex-avisos-2712 revisao-lex | tar -x -C "$PACOTE"
PACOTE="$PACOTE/revisao-lex"
git switch -c fix/djen-entrega-2712 origin/main
for n in 01-publicacoes 03-resiliencia; do
  git apply --check "$PACOTE/$n.patch"
  git apply "$PACOTE/$n.patch"
done
git diff --check
node --test test/djen-alerts.test.js test/djen-monitor.test.js test/diario-antigo.test.js test/deadline-scheduler.test.js test/pje-mni.test.js
git diff --stat
```

Antes de publicar, execute também a suíte completa do repositório e a CI. Se divergir, interrompa a aplicação e concilie por função. Preserve alterações locais. Para Conversas, em outra branch limpa, execute git apply --check e git apply sobre 02-conversas.patch, seguido de node --test test/conversa-titular.test.js e da revisão de segurança exigida no projeto.

## Mapa após a aplicação conjunta

| Arquivo | Linha de referência | O que revisar |
|---|---:|---|
| bot.js | 982 | conferirEntradas ativa o modo detalhado. Confira o vínculo do destinatário CHAT_ID com o advogado. O código não cadastra outro destinatário. |
| lib/djen-alerts.js | 108 | detalhar distingue sigilo e atraso. Até seis mensagens por ciclo, com capacidade reservada ao fluxo atual. Cada ID entra no recibo somente após retorno positivo do canal. |
| lib/djen-alerts.js | 130 | lerJanela também busca importado_em nos últimos dez dias. Arquivo histórico comum limitado a 31 dias de disponibilização, com exceção para texto indicativo de sigilo. A coleta normal permanece se a extra falhar. |
| lib/djen-vigia.js | 62 e 79 | Releitura diária dos 21 dias anteriores e aviso de leitura incompleta. Verifique tempo por OAB, volume de regravações e limites do tribunal antes de liberar. |
| lib/djen-monitor.js | 146 | syncWindows preserva lacunas anteriores, com blocos de até sete dias por OAB e nome. |
| lib/djen-tratamento.js | 44, 106 e 201 | Filtra links HTTPS judiciais, mostra ignoradas, marca sigilo para revisão urgente e pagina por ID até o limite de segurança. |
| office-ui-v2.js | 383 e 447 | Abre link do tribunal e texto completo gravado sem exigir iniciar confirmação de prazo. |
| lib/conversa-titular.js | 106 e 121 | Persistência, atualização de cache e tópico. A memória privada continua compartilhada como na base. |
| lib/office-routes.js | 706 | POST de continuidade, conferência de conta, versão e reserva de pedido. Histórico particular separado da recepção. |
| bot.js | 9416 e 10887 | continuarPeloApp e configuração. Vincular LEX_CONTA_TITULAR_TELEGRAM ao ID interno da conta admin do próprio titular, verificado no servidor. Sem vínculo o envio fica bloqueado. Nunca usar o token do bot nesse campo. |
| office-conversa-ui.js | 46 | Compositor para o titular. Não repetir automaticamente se a entrega for incerta. |
| office-ui-v2.js | 711 | Atualiza histórico do cliente sem recriar a caixa de digitação. |

## Evidência e limites

78 testes passaram localmente em seis arquivos de teste com dependências do recorte de revisão. Incluem atraso de 16 dias, sigilo, primeira rodada, lote de 53, recuperação com publicação atual, falha complementar, item 501, conta errada, concorrência e falha de gravação. Simulação em Chromium com largura de 390 px e API falsa. Conferida aplicação dos três patches em cópia limpa dos arquivos de referência. Não houve teste de entrega externa nem homologação de produção.

- Em homologação use conta e bot de teste. Confira se o ID aparece no aparelho do advogado, se falha de rede deixa pendência, se a rodada seguinte evita repetição após sucesso e se o app recarrega a versão atual ao voltar do Telegram. Recibo antigo pode representar só um resumo. Faça reconciliação assistida sem apagar os recibos existentes.
- Monitore atraso entre disponibilização, importação e aviso. A carga inicial pode gerar vários lotes. A busca por sigilo depende do texto. A vigia ainda tem janela horária. A consulta de recentes tem limite de 10 mil itens. Verifique se existe outro coletor ou conta de advogado sem cobertura. Uma falha depois do envio e antes do recibo pode repetir o alerta.
- A correção usa o Diário e os canais já configurados. Não ativa PJe autenticado, MNI, eproc, Gmail, WhatsApp desligado ou acesso a sigilo. O advogado habilitado confere os autos. Não abrir atos que deem ciência automaticamente. Nunca deduzir tempestividade pela ausência de prazos confirmados.
- Conferir autorização de cada ação no servidor antes de habilitar a retomada. A reserva por UUID não substitui trava distribuída para pedidos distintos. Conferir tópico e respostas enviadas fora de env, que podem gerar estado incerto. Links com autenticação podem exigir sessão. Não há importação de mensagens antigas que não tenham sido guardadas.
- Não aplicar em conjunto as alterações de cobrança, permissões de secretaria e migrações pendentes. Continuam fora deste pacote. Nenhuma migração ou exclusão de dados é necessária para estes patches.

## Reversão

Retirar LEX_CONTA_TITULAR_TELEGRAM desabilita o envio particular. Reverter os commits de integração em ordem inversa e publicar a versão anterior. Preservar histórias, reservas e recibos. Não zerar o banco nem marcar em massa como lido. Após liberar, registrar no PR o commit em cada serviço, teste no aparelho, hora e resultado, sem dados de clientes.
