# Prova do LEX, citação no tribunal e julgados novos

Escrito em 25/12/2026. O LEX ajuda o advogado e não o substitui.

## 1. Os agentes, lidos no código

| Agente | O que faz | Modelo padrão | De onde tira | Ponto fraco achado | Situação |
| --- | --- | --- | --- | --- | --- |
| Leitor de prazo do Diário (`lib/deadline-suggestion.js`, `lib/prompts-ia.js`) | Acha o prazo na intimação e propõe a data. O programa calcula, a IA só escolhe entre os achados | Opus 5 | Texto do DJEN e calendário | Não lia "15 (quinze) dias"; calava em prazo de horas, data marcada e ordem imediata; resposta da IA podia voltar vazia | Corrigido e medido sem IA |
| Gestor da conversa (`lex_agente_vivo_core.js`) | Conversa, consulta e prepara mudança no processo | Opus 5 | Carteira, ferramentas | A IA recebia o texto `${OPERADOR}` no lugar do nome; pede a mesma pergunta de fechamento em toda resposta | Nome corrigido; instrução não mudou (só depois de medir com IA) |
| Redator e tarefas (`lib/task-engine.js`, `/api/vivo/peca/gerar`) | Confere o caso e redige | Opus 5 | Documentos do processo | Peça cortada no limite saía como pronta; citação da nossa minuta não era conferida | Corrigido; qualidade da peça não medida |
| Auditor de peça (`lib/citation-audit.js`) | Lista as citações e acusa erro certo | Programa e Opus 5 | A própria peça | Não via lista de súmulas, classe por extenso, decreto-lei, ano errado de lei | Corrigido e medido sem IA |
| Perito (`lib/pericial-standard.js`) | Barra laudo sem fonte ou memorial | Opus 5 | Documento de leitura confiável | Barrava "lucro presumido"; não refazia as contas | Corrigido e medido sem IA |
| Pesquisador e revisor de jurisprudência | Duas pesquisas em site oficial | Fable 5.1 | Busca na web | Não conferia se o número citado estava na página; pesquisa longa parava pela metade | Corrigido; qualidade da pesquisa não medida |
| Pesquisador de juízes | Padrão decisório só com trecho literal | Opus 5 | Decisões fornecidas | Nenhum grave achado na leitura | Sem mudança |
| Atendimento nos canais | WhatsApp e Telegram | Sonnet 5 e Haiku 4.5 | Conversa e carteira | Não avaliado aqui | Sem mudança |

## 2. A prova

`npm run prova` roda a parte sem IA: de graça, sem rede, em cada mudança no GitHub. Um caso que o LEX acertava e passa a errar **reprova**, mesmo que a média suba.

| Área | Casos | LEX no ar (main 94e2153) | Este ramo |
| --- | --- | --- | --- |
| Prazo na intimação | 47 | 10 | 47 |
| Citações da peça | 18 | 5 | 18 |
| Conferência do laudo | 12 | 6 | 12 |
| Pesquisa com fonte | 6 | não existe | 6 |
| Citação no tribunal | 34 | não existe | 34 |
| Julgado novo x processo | 11 | não existe | 11 |
| Reserva (escrita antes da correção) | 39 | 7 | 39 |

**Como ler:** os casos miram pontos fracos conhecidos. "10 de 47" não é a taxa de erro no dia a dia, e "47 de 47" não quer dizer que o LEX não erra. Um caso real que falhar deve virar caso da prova.

### O que o leitor de prazo avisa em vez de calcular

Hora, mês, data marcada, audiência ou perícia, ordem imediata ou com urgência, prazo em dobro, sucessivo e prazo sem número. O aviso vai na mensagem do Diário (as de hora e as imediatas na frente), na lista do que falta tratar e no campo `alerta_texto` das intimações, que a tela ainda precisa mostrar. Em dobro e sucessivo, a data proposta é a mais cedo. Conhecido e não coberto: prazo acima de 6 meses, prazo em anos e o dia de começo do prazo comum quando há vários réus.

O gabarito está em `evals/prova/`, com a fonte de cada um em `fontes.json`. **A conferência do gabarito pelo advogado está pendente**: o campo `conferencia_do_advogado` só muda com nome e data de quem conferiu.

## 3. A parte com IA (não rodada)

A conta de IA está sem crédito. **Nenhum agente foi medido com a IA de verdade.** O que está pronto:

- `npm run prova:ia:custo` mostra o custo suposto sem chamar ninguém.
- `node scripts/prova/ia.js --minima --teto 5 --autorizado`: 8 casos, custo suposto de US$ 3,07 com os modelos de hoje.
- `node scripts/prova/ia.js --teto 8 --autorizado`: 12 casos, custo suposto de US$ 5,05.

O consumo por caso é suposição até a primeira rodada. O programa para antes de passar do teto. Preços lidos em 25/12/2026 na página oficial da Anthropic.

## 4. Citação conferida no tribunal

`lib/conferir-na-fonte.js` procura cada súmula, tema e julgado na base aberta do STJ e compara número, órgão, relator, data e o trecho entre aspas.

- **confere**: o que a peça afirma e a fonte traz é igual.
- **difere**: a fonte foi lida e mostra outra coisa; aparecem as duas versões.
- **não consegui confirmar**: fonte fora do ar, decisão fora da base ou trecho que não está lá. Nunca vira palpite.

O que **não** alcança: STF, TJs e TRFs (sem base aberta que o LEX leia); decisão de um ministro só; acórdão do STJ anterior a maio de 2022 que não seja repetitivo; trecho do voto; texto dos artigos de lei. A paráfrase não é comparada: o sentido do uso é com o advogado.

Entra sozinha na auditoria antes do protocolo e nas minutas do LEX. `LEX_CONFERIR_FONTE=0` desliga. `scripts/prova/fonte-ao-vivo.js` lê o site de verdade; roda no GitHub, separado, uma vez por semana. Na primeira leitura de verdade ela achou duas falhas que a amostra não mostrava (súmulas novas escritas em outro formato e relator trocado por ministro que só votou); as duas viraram casos da prova.

## 5. Julgados novos

`lib/vigia-julgados.js` lê os repetitivos e o último mês de acórdãos do STJ, a cada seis horas entre 8h e 20h, e liga por assunto aos processos ativos. Decisão sem número, relator, data ou página oficial é descartada.

- O aviso vai só ao titular, no máximo três por processo em cada leitura. O processo não muda e nada vai ao cliente.
- **Fortalece ou ameaça** exige IA e trecho literal dos dois lados. Desligado: sai "efeito a conferir". Liga com `LEX_VIGIA_IA=1`.
- STF, TRF e TJ: o advogado informa a decisão com a página oficial (ferramenta `julgados`, ação `registrar`).
- Rota para a tela: `GET` e `POST /api/escritorio/julgados`. `LEX_VIGIA_JULGADOS=0` desliga tudo.
- Os assuntos acompanhados não são regra de crédito rural: as regras esperam a confirmação do titular.

## 6. Trocar de modelo

1. Rodar a prova com IA no modelo de hoje e no candidato, com autorização de gasto.
2. `node scripts/prova/comparar-modelos.js hoje.json candidato.json`. Só passa se o candidato acertar tudo o que o atual acerta.
3. O titular decide. A troca é uma variável no servidor, e o programa mostra a que volta atrás.

| Uso | Hoje (US$ por milhão, entrada e saída) | Candidato, sem medir |
| --- | --- | --- |
| Geral | Opus 5: 5 e 25 | Opus 5.6: 4 e 20 |
| Jurídico | Fable 5.1: 10 e 50 | Fable 5.2: 8 e 40 |
| Conversa | Sonnet 5: 2 e 10 | Sonnet 5.6: 2 e 10 |
| Rápido | Haiku 4.5: 1 e 5 | Haiku 5.5: 0,10 e 0,50 |

**Os agentes não mudam a própria instrução.** Mudança em instrução é proposta, passa na prova e é aprovada, como qualquer código. As instruções do prazo e da pesquisa ficam em `lib/prompts-ia.js`, as mesmas que a prova usa.

## 7. LEX e as IAs gerais

| | IA geral (Claude, ChatGPT) | LEX |
| --- | --- | --- |
| Redigir, resumir, analisar documento | Igual ou melhor: o LEX usa os mesmos modelos | Sem vantagem |
| Pesquisar na web | Já faz | Só aceita página oficial e diz qual número ficou sem fonte |
| Revisar contrato | Já tem módulos jurídicos prontos | Sem vantagem |
| Conhecer os processos do escritório | Só o que a pessoa enviar ou ligar | Carteira, andamentos e documentos |
| Intimação e prazo do Diário | Não vem pronto | Lê o DJEN e calcula pelo calendário do tribunal |
| Citação conferida na base do tribunal | Não vem pronto | STJ, com três respostas |
| Qualidade medida | A do modelo em geral, não a da advocacia brasileira | Prova própria; parte com IA ainda não rodada |

A coluna da IA geral vale para o uso comum em 25/12/2026 e não é teste lado a lado. Redação bonita não protege o LEX. O que protege: dado do escritório, fonte oficial, conferência que se pode refazer e prova que cresce com cada erro real.

### Rodar a parte com IA pelo GitHub

Com a chave no cofre do repositório (`ANTHROPIC_API_KEY`) e o sim do titular, grave `evals/prova/rodada-ia.json` com `teto_usd`, `minima` e `autorizada_em` no ramo da prova. Isso começa **uma** rodada (`.github/workflows/prova-ia.yml`), que para no teto. Conta sem crédito para na primeira recusa, sem custo e sem nota.
