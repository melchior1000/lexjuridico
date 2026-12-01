# LEX Pericial — inventário de dependências, licenças, vulnerabilidades e custos

Levantado em 30/11/2026 no ramo `feat/pericia-nucleo-v0.3`. Números conferidos por comando
(`package-lock.json`, `node_modules/*/package.json`, `npm audit`), não por memória.

## 1. O que o núcleo pericial usa

| Módulo | Depende de | Novo? |
|---|---|---|
| `lib/pericia/decimal.js` | nada (BigInt do Node) | — |
| `lib/pericia/validacao.js` | nada | — |
| `lib/pericia/temporal.js` | `node:crypto`, `lib/event-ledger.js` | reaproveitado |
| `lib/pericia/calendario-bancario.js` | `lib/forensic-calendar.js` (feriados fixos) | reaproveitado |
| `lib/pericia/rastreio.js` | `node:crypto`, `lib/event-ledger.js` | reaproveitado |
| `lib/pericia/evidencias.js` | `node:crypto`, `lib/document-gate.js`, `lib/event-ledger.js` | reaproveitado |
| `lib/pericia/importacao.js` | `lib/document-reader.js` (→ `pdf-parse`, já no LEX) | reaproveitado |
| `lib/pericial-bank-engine.js` (0.2) | nada | — |

**Nenhuma dependência nova foi adicionada ao `package.json`. Nenhum código externo foi copiado.**

Ferramentas usadas só fora do programa, para gerar os oráculos de teste (não vão para produção):

| Ferramenta | Versão | Licença | Uso |
|---|---|---|---|
| Python `decimal` (biblioteca padrão) | 3.13 | PSF | oráculo independente do núcleo decimal |
| `bizdays` (wilsonfreitas/python-bizdays) | 2.0.0 | MIT | lista ANBIMA usada como oráculo do calendário (dados copiados para `test/fixtures`, com crédito) |

## 2. Dependências do LEX (diretas)

| Tipo | Pacote | Faixa | Instalada | Licença |
|---|---|---|---|---|
| produção | fast-xml-parser | ^5.11.1 | 5.11.1 | MIT |
| produção | jszip | ^3.10.1 | 3.10.1 | MIT ou GPL-3.0 (opção MIT) |
| produção | nodemailer | 10.0.1 (fixa) | 10.0.1 | MIT-0 |
| produção | pdf-lib | ^1.17.1 | 1.17.1 | MIT |
| produção | pdf-parse | ^1.1.1 | 1.1.1 | MIT |
| produção | pg | ^8.23.0 | 8.23.0 | MIT |
| desenvolvimento | @electric-sql/pglite | ^0.5.8 | 0.5.8 | Apache-2.0 |
| desenvolvimento | @eslint/js, eslint, globals | — | 10.0.1 / 10.10.0 / 17.12.0 | MIT |

Árvore completa (124 pacotes): MIT 92, Apache-2.0 13, ISC 7, BSD-2 6, BSD-3 1, 0BSD 1, MIT-0 1,
BlueOak-1.0.0 1, MIT AND Zlib 1, MIT OR GPL-3.0 1. Nenhuma licença que obrigue abrir o código do LEX.

## 3. Vulnerabilidades (`npm audit`, 30/11/2026) — nenhuma no código pericial

| Pacote | Gravidade | Direta? | Risco | Correção disponível |
|---|---|---|---|---|
| **nodemailer** | **alta** | sim | cache de DNS global reaproveita o `servername` TLS entre transportes: **credencial SMTP de um escritório pode vazar para outro** (GHSA-6vj9-mwq6-2f5v) | 10.6.2 (sem quebra de versão) |
| brace-expansion | alta | não (eslint) | negação de serviço por expressão maliciosa | sim |
| minimatch | moderada | não (eslint) | negação de serviço | sim |
| eslint / @eslint/config-array | moderada | ferramenta de desenvolvimento | via minimatch | sim |
| fast-xml-parser | baixa | sim | consumo quadrático de CPU com tag não fechada (GHSA-474x-hrwr-fgx4) | sim |

Recomendação: atualizar o **nodemailer** em PR próprio e prioritário, antes de qualquer
implantação multiescritório. As demais ficam em PR de manutenção. Não foi feito neste ramo
para não misturar frentes.

Risco conhecido sem alerta formal: **pdf-parse 1.1.1** usa um pdf.js antigo e falhou ao ler PDF
gerado pelo pdf-lib ("bad XRef entry"). A leitura de PDF real de extrato bancário **não está comprovada**.

## 4. Custos operacionais

- Infraestrutura nova: **nenhuma** (sem serviço, banco, fila ou plano pago novo).
- IA: o núcleo pericial **não chama IA**; custo de IA por cálculo = zero.
- Processamento: os 87 testes periciais rodam em cerca de 1 segundo, incluindo 13.149 dias de
  calendário e 950 casos aleatórios.
- Persistência: o caderno de evidências e o registro temporal funcionam em memória, com
  exportação e verificação. Gravar no Supabase exige migração e aprovação (não feito).
- Candidatos avaliados e **não incorporados**: python-bcb, docling, pdfplumber, camelot,
  ofxparse, benford_py, sicor (GPL), TigerBeetle. Qualquer incorporação futura passa por
  verificação de licença e segurança. O `sgs-peritos` foi descartado por suspeita de vírus.
