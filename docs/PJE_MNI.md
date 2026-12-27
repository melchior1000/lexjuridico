# Ligação com os tribunais (PJe e eproc)

## O que o LEX pede ao tribunal

| Ação | Operação MNI | Dá ciência? | De fábrica |
|---|---|---|---|
| Ver a lista de intimações pendentes | `consultarAvisosPendentes` | Traz só a lista, sem o texto. O MNI trata o teor em outra operação | Única usada |
| Ler cabeçalho e movimentos | `consultarProcesso` com `incluirDocumentos=false` | Nenhuma fonte oficial conferida garante que não. O acesso à íntegra vale como vista pessoal (Lei 11.419/2006, art. 9º, §1º) | **Desligada** (`PJE_MNI_LER_PROCESSO=1` liga) |
| Abrir o texto da intimação | `consultarTeorComunicacao` | **Sim** (Lei 11.419/2006, art. 5º, §1º) | **Desligada** (`PJE_MNI_ABRIR_TEOR=1` liga; mesmo ligada, só o advogado, com a frase exata) |

As duas desligadas só voltam com decisão expressa do advogado e, para a leitura do processo, com resposta escrita do tribunal. A tela não promete que "consultar não dá ciência".

O prazo do advogado conta da publicação no DJEN (Res. CNJ 455/2022, art. 11, §3º, redação da Res. 569/2024). A lista do tribunal é complemento.

## O advogado liga na tela

Mais, **Diário e tribunais**. Cada tribunal aparece como *Falta o tribunal*, *Pronto para ligar*, *Ligado* ou *Parado*. O botão Ligar só existe em tribunal liberado (abaixo). Quem preenche CPF e senha é o próprio advogado.

- **Teste antes de guardar:** o LEX pede a lista ao tribunal. Se for recusado, nada é guardado. Duas recusas em uma hora travam novas tentativas, para não bloquear o acesso dele.
- **Cofre:** CPF e senha vão ao banco cifrados (AES-256-GCM, registro `lex_acesso_tribunal`). A chave é derivada de `LEX_COFRE_KEY` ou, na falta, de `SUPABASE_KEY`, que só existem no servidor. Trocar essa chave invalida o acesso guardado: o LEX para e pede para apagar e ligar de novo.
- **Nunca voltam:** CPF e senha não aparecem em tela, resposta, registro nem mensagem de erro.
- **Parar e apagar:** parar suspende a leitura; apagar tira o CPF e a senha do banco.
- **Senha recusada depois:** o LEX para na hora e avisa.

## Liberar um tribunal

Nenhum vem liberado. Antes, ter a resposta **escrita** do tribunal de que aceita a consulta de escritório de advocacia com a credencial do advogado, e o endereço oficial. Então gravar em `configuracoes`, chave `lex_tribunais_liberados`:

```json
{"itens":{"SIGLA":{"endereco":"https://endereco-oficial.jus.br/...","prova":"documento e data","em":"AAAA-MM-DD"}}}
```

Só vale endereço HTTPS em `.jus.br`. Tirar a sigla do registro para a leitura.

### O que cada tribunal diz (conferido em 27/12/2026)

| Tribunal | Situação |
|---|---|
| TRF6 | Portal do MNI 2.2.3: pedido por ofício do órgão, com IP, e senha própria de integração. O termo de uso, que alcança o eproc, veda robô sem autorização e diz que a credencial é pessoal e intransferível. **A senha do advogado não serve.** |
| TRF1 | A página oficial não abriu para leitura. Guia técnico de terceiro diz que a liberação é por IP e não atende pessoa física. **Falta confirmar.** |
| TJMG | A página do MNI cita escritórios de advocacia, com certificado ICP-Brasil. No eproc (Portaria Conjunta 1720/2025) só órgão público pede integração. O PJe está sendo trocado pelo eproc até 23/04/2027. |
| TJDFT | As perguntas frequentes falam de sistemas de outros órgãos. Nada sobre escritório particular. **Falta confirmar.** |
| TJGO | O endereço do MNI é público no Projudi, sem condições escritas. **Falta confirmar.** |
| TJSP | Só fonte de terceiro. **Falta confirmar.** |

## Pelo WhatsApp/Telegram

- "intimações do PJe" / "tem expediente pendente?" — lista com a data da ciência tácita.
- "tem intimação nova?" — DJEN e PJe juntos.
- Só com `PJE_MNI_ABRIR_TEOR=1`: "abrir intimação TJMG #123" — o LEX avisa que abrir dá ciência e pede a frase exata.
- "CONFIRMO CIENCIA TJMG 123" — abre o teor, grava o texto, registra o andamento no processo e informa que o prazo do advogado conta do DJEN. Só perfil advogado/admin. A autorização vale 10 minutos e só para aquele aviso.
- O bom dia inclui o total de expedientes e a próxima ciência tácita.

## Configuração antiga, pelo servidor

Continua valendo para credencial institucional. Para a senha do próprio advogado, usar a tela.

Ver `config/lex.env.example`: `PJE_MNI_TRIBUNAIS`, `PJE_MNI_CPF`, `PJE_MNI_SENHA` e, se o tribunal exigir TLS mútuo, `PJE_MNI_PFX_BASE64`/`PJE_MNI_PFX_SENHA`.

- O endereço tem que ser HTTPS em domínio `.jus.br`, para a senha não ser enviada a outro servidor.
- Senha e certificado nunca aparecem em log, erro ou resposta.
- `npm run status:integracoes -- --live` testa o acesso em cada tribunal com `consultarAvisosPendentes`, que traz só a lista.
- `GET /api/escritorio/pje/avisos` lista os expedientes para a interface. `POST /api/escritorio/pje/sincronizar` força uma leitura (advogado/admin).

### TRF6 / eproc: credencial MNI não é login pessoal

O TRF6 informa oficialmente que a integração via MNI atual usa a versão **2.2.3** e depende de **credenciamento institucional prévio**: o órgão/sistema solicitante envia ofício com identificação, IP público e gestor; depois a equipe técnica do tribunal fornece o **usuário e a senha de integração**.

Por isso, no LEX:
- `PJE_MNI_EPROC_USUARIO` e `PJE_MNI_EPROC_SENHA` são credenciais de **integração MNI fornecidas pelo tribunal**;
- CPF, OAB, senha pessoal do eproc, certificado ou 2FA do advogado **não substituem** esse credenciamento;
- `PJE_MNI_EPROC_NS_SERVICO` e `PJE_MNI_EPROC_NS_TIPOS` devem reproduzir os namespaces do WSDL homologado pelo tribunal;
- sem esse conjunto, o TRF6 permanece `não configurado` e o LEX não chama dado local de “conferido”;
- consulta pública e DJEN podem servir como fontes oficiais de leitura básica enquanto a integração MNI não é credenciada, respeitados sigilo e disponibilidade do tribunal.

Fonte oficial: portal do TRF6, “Modelo Nacional de Interoperabilidade - Integração”.

## Limites conhecidos — homologar por tribunal

1. **MNI é integração de sistema, não presunção de login pessoal.** Cada tribunal define credenciais e onboarding. No TRF6/eproc, o portal oficial exige credenciamento institucional e fornece usuário/senha próprios.
2. **Namespaces e endereço** seguem a versão 2.2.2 publicada pelo CNJ. Se o WSDL do tribunal divergir, ajustar `PJE_MNI_NS_SERVICO`/`PJE_MNI_NS_TIPOS`. O parser não depende de prefixo.
3. O ambiente de desenvolvimento não alcança `*.jus.br`. Os testes usam respostas no formato do MNI 2.2.2, e a primeira leitura real precisa ser feita com o advogado, conferindo a lista no painel do PJe.
4. **Protocolo/peticionamento** (`entregarManifestacaoProcessual`) não foi implementado de propósito: exige assinatura com certificado e revisão humana.
5. O cofre da tela é por instalação. Com vários escritórios na mesma instalação, separar por escritório.

## Fontes

- CNJ — Modelo Nacional de Interoperabilidade, versão 2.2.2 (`servico-intercomunicacao-2.2.2`, `tipos-servico-intercomunicacao-2.2.2`).
- SEEU/PJe — Consulta de Avisos Pendentes e Teor da Comunicação: https://docs.seeu.pje.jus.br/docs/documentacao-tecnica/manual_avisos_pendentes_comunicacao/ (a consulta ao teor registra a ciência e inicia o prazo).
- Lei 11.419/2006, art. 5º, §§1º e 3º; CPC, art. 231, V.

## Atualizar a carteira (andamentos e partes)

Só com `PJE_MNI_LER_PROCESSO=1`. Desligado, o LEX explica o motivo e segue pelo Diário.

- Pelo WhatsApp/Telegram/web: "atualize meus processos" (toda a carteira) ou "atualize o processo da Maria" / CNJ.
- Botão "Atualizar do tribunal" na tela do processo (usa PJe; sem PJe conectado, Datajud, que não traz partes).
- Automático: uma vez por dia, na primeira ronda da vigia a partir das 6h; andamentos novos geram aviso.
- Usa `consultarProcesso` com `incluirDocumentos=false`. Tribunal deduzido do CNJ (J.TR): 8.13=TJMG, 8.26=TJSP, 4.06=TRF6 etc.
- Campo número com vários autos ("6002060-50... / Embargos 6002846-94...") atualiza todos; campo que começa com texto ("A confirmar — vinculado a...") não atualiza, porque o número citado é de outro processo.
- O relatório diz o que não foi atualizado e por quê: sem CNJ, tribunal não conectado, falha do tribunal.
