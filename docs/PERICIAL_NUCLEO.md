# LEX Pericial — núcleo v0.3 (bancário e crédito rural)

Assistente de análise. Não substitui o perito nem a responsabilidade técnica do profissional
habilitado. `liberacaoProfissional` é sempre `false`: não existe caminho automático de laudo.

## Arquitetura

```
documento ──► caderno de evidências (hash, versões, quarentena, trilha encadeada)
                 │
                 ▼
          importação (csv-extrato-br · ofx · pdf-texto) ──► candidatos PENDENTES
                 │                                   revisão humana escolhe tipo e rubrica
                 ▼
          eventos com evidência revisada ──► verificarEntrada (hash + revisor conferidos)
                 │
                 ▼
          rastreio de contaminação (lotes LIMPO / Q|direto / Q|reflexo)
          motor 0.2 de lançamentos (conciliação por rubrica)
                 │            ▲
                 ▼            │ decimal certificado · registro temporal · calendário bancário
          resultado + certificado SHA-256 ──► registrado na trilha
```

| Módulo | Função |
|---|---|
| `lib/pericia/decimal.js` | ponto fixo de 40 casas; potência fracionária por raiz inteira certificada; arredondamento sempre explícito |
| `lib/pericia/temporal.js` | índices, normas, calendários e metodologias por vigência e por data de conhecimento |
| `lib/pericia/calendario-bancario.js` | dias úteis bancários 2000–2035 (v1 até 2023; v2 com 20/11 desde 2024) |
| `lib/pericia/rastreio.js` | contaminação entre contratos, sensibilidade à política, indícios de duplicidade |
| `lib/pericia/evidencias.js` | integridade documental, revisão humana, trilha de auditoria |
| `lib/pericia/importacao.js` | adaptadores e fila de revisão |
| `lib/pericial-bank-engine.js` | motor 0.2: reconstituição e conciliação por rubrica de um contrato |

## Escolhas metodológicas explícitas

- **Arredondamento:** o modo é parâmetro obrigatório (`HALF_UP`, `HALF_EVEN`, `DOWN`, `UP`).
- **Política de redução:** quando um pagamento ou movimento atinge rubrica com dinheiro limpo e
  questionado misturados, a política (`proporcional`, `questionado_por_ultimo`,
  `questionado_primeiro`) é obrigatória. `sensibilidade()` mostra se a conclusão depende dela.
- **Rateio:** maior resto, com desempate alfabético. É exato e determinístico.
- **Estorno:** abate o lote ainda aberto da própria cobrança; o excedente vira crédito do devedor
  ("devolvido"). Se a devolução superar o pagamento rastreado, o resultado traz um alerta.
- **Calendário:** a contagem de dias úteis inclui o dia inicial e exclui o final.

## Comprovação

| Prova | Resultado |
|---|---|
| Núcleo decimal × Python `decimal` (exp/ln, precisão 120) | 183 casos iguais em 30 casas e em centavos (dois modos) |
| Calendário × ANBIMA (bizdays) | 13.149 dias, nenhuma divergência |
| Rastreio × memoriais calculados à mão | 6 cenários, incluindo a cadeia A→B→C e o seguro financiado |
| Propriedades com semente fixa | conservação (400 casos), saldo líquido independente da política (150), entrada embaralhada (100), mutações hostis (300), motor 0.2 (3.000 sequências) |
| Suíte completa do LEX (`npm run verify`) | 1.264 testes passando, 0 falhas |
| Cobertura de linhas dos módulos periciais | 98,5% (ramificações 86,7%) |

Para regenerar os oráculos:
- `python3 -I scripts/pericia/oraculo_decimal.py`
- `python3 -I scripts/pericia/oraculo_calendario.py <bizdays>/data/ANBIMA.json`

## Catálogo B01–B14 — situação comprovada

| ID | Verificação | Estado | Prova |
|---|---|---|---|
| B01 | Titularidade, espécie e garantidores | Pendente | — |
| B02 | Integridade de títulos e aditivos | Parcial: integridade e versões do documento; conteúdo dos aditivos não | evidencias |
| B03 | Continuidade dos extratos e saldos | Parcial: controles pontuais (0.2) | bank-engine |
| B04 | Liberações e destinação | Pendente | — |
| B05 | Pagamentos e estornos | **Feito** (lançamentos informados) | rastreio + 0.2 + propriedades |
| B06 | Reprodução da cobrança | Parcial: fatores e calendário prontos; recálculo por contrato não | decimal, calendário |
| B07 | Taxa aplicada × pactuada | Parcial: taxas equivalentes certificadas; comparação por contrato não | decimal |
| B08 | Capitalização | Parcial: rastreada; legalidade não avaliada | rastreio |
| B09 | Mora e multa | Pendente | — |
| B10 | Tarifas e acessórios | Parcial: indício de duplicidade; legalidade não avaliada | rastreio |
| B11 | Seguros e reflexos | Parcial: reflexo quantificado; adesão e venda casada exigem análise humana | rastreio |
| B12 | Refinanciamentos | **Feito**: contaminação entre contratos sem dupla contagem | rastreio + adversariais |
| B13 | Prorrogações | Pendente | — |
| B14 | Norma histórica e sobreposição | Parcial: registro temporal pronto; MCR e resoluções do CMN não carregados | temporal |

Cobertura funcional comprovada: 2 feitas + 8 parciais (meio ponto cada) = **6 de 14 (43%)**.

## O que ainda não existe (não declarar como pronto)

1. Recálculo de juros contratuais por data, aditivo e taxa (as peças estão prontas; falta o motor de contrato).
2. Base normativa histórica carregada (MCR, Res. CMN, taxas do Banco Central).
3. Leitura de PDF real de extrato comprovada (o leitor atual do LEX falhou num PDF gerado pelo pdf-lib).
4. Persistência do caderno e do registro no banco (exige migração aprovada).
5. Ligação com o LEX: API autenticada, tela, isolamento por escritório.
6. Validação por contador independente e teste com documentos reais autorizados (fora do repositório).

Nenhum documento ou dado de cliente deve ser inserido neste repositório.
