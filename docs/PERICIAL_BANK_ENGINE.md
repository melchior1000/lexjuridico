# Motor bancário pericial — incremento 0.2.0

Assistente de análise. Não substitui o perito nem a responsabilidade técnica do profissional.

## Executar
`node --test test/pericial-bank-engine.test.js`

O núcleo usa centavos inteiros (BigInt internamente, texto na entrada/saída), sem dependências novas.
- referenceInterest: períodos inteiros homogêneos, taxa racional, juros simples/compostos, arredondamento half-up por período. Não aplica calendário nem cláusulas reais.
- replay: reconstituição de lançamentos informados por componente, com controles intermediários, divergências, estornos parciais e capitalização por transferência. Controle final não significa cobertura documental integral nem reprodução independente de juros.
- validateChain: validação estrutural de alocações entre eventos confirmados, com limite por origem/destino, isolamento de caso e ordenação temporal estrita. Não prova o vínculo ou a identidade do titular; não propaga cenários ainda.
- professionalRelease é apenas marcador fixo false: ainda não existe fluxo de aprovação. A evidência é validada estruturalmente, não autenticada.

## Catálogo B01–B14 / situação de implementação
| ID | Verificação | Estado |
|---|---|---|
| B01 | Titularidade, espécie e garantidores | Pendente; identidade contratual e caso apenas |
| B02 | Integridade de títulos e aditivos | Pendente |
| B03 | Continuidade dos extratos e saldos | Parcial: controles pontuais, sem cobertura temporal |
| B04 | Liberações e destinação | Pendente |
| B05 | Pagamentos e estornos | Parcial: eventos identificados e estorno vinculado |
| B06 | Reprodução da cobrança | Parcial: conciliação dos lançamentos, sem recomputar juros contratuais |
| B07 | Taxa aplicada e taxa pactuada | Pendente |
| B08 | Capitalização | Parcial: transferência entre componentes |
| B09 | Mora e multa | Pendente |
| B10 | Tarifas e rubricas acessórias | Pendente |
| B11 | Seguros e seus reflexos | Pendente |
| B12 | Refinanciamentos | Parcial: alocações, sem recálculo sucessor |
| B13 | Prorrogações | Pendente |
| B14 | Norma histórica e sobreposição | Pendente |

## Próximos incrementos
1. Registro autenticado de documentos, evidências e eventos; versão/hash e prevenção de duplicação na importação.
2. Motor de accrual com data de valor, calendário, aditivos, bases, imputação e controles independentes; política explícita de centavo.
3. Cadeia com componentes, identificação de titular, confirmação da destinação e propagação revisional sem dupla contagem.
4. Catálogo executável de regras, estados de revisão, trilhas e exportações; API autenticada e interface do LEX.
5. Validação profissional em dados autorizados fora deste repositório público.

Nenhum documento ou dado de cliente deve ser inserido neste repositório público.

## Correções da revisão do PR 169

- Abertura exige sequence (0 para início do dia) e creditCents explícitos. Controle também exige creditCents. Mudança de esquema experimental: atualizar os chamadores.
- Pagamento e crédito acima da rubrica geram crédito segregado. debtCents é dívida bruta; creditCents é valor não imputado; totalCents é diferença aritmética. Não implica compensação ou restituição jurídica. Novo débito não consome o crédito automaticamente.
- Eventos no dia inicial são aceitos apenas depois da sequência de abertura. IDs de eventos e controles são únicos dentro da execução.
- payment exige policy revisada: art354 com valores de juros vencidos e ordem entre espécies quando ambas vencidas; rubricas acessórias exigem modo documented, com ordem e limites elegíveis expressos. Exceções do art. 354 não são inferidas pelo motor. Referência: https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm
- Estorno de crédito por rubrica desfaz primeiro seu excedente e depois a baixa; estorno integral de payment desfaz a alocação efetiva. Estorno parcial multirrubrica, restituição e compensação de créditos permanecem fora do escopo.
- Quatro regressões reproduzidas contra 0.1.0. Os 28 testes foram executados isoladamente em runtime JavaScript com adaptador de assert/test. Execução real via node --test, lint e CI integral ainda deve ser confirmada.
