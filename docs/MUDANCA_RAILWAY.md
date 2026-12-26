# Levar o servidor do LEX do Render para o Railway (grátis, sem cartão)

Preparado em 26/12/2026. As telas continuam na Vercel; só o servidor (a parte que fica ligada,
lê o Telegram e guarda os processos no Supabase) muda de casa.

## Por que o Railway
- Plano grátis com US$ 5 de uso por mês, sem cartão (docs.railway.com/pricing/free-plan, lido em 26/12/2026).
- Limite por serviço: 0,5 GB de memória e 1 vCPU. O LEX usou de 55 a 94 MB entre 20 e 26/12 (painel do Render).
- Preço: US$ 10 por GB de memória por mês e US$ 20 por vCPU por mês (docs.railway.com/pricing/plans).
  Conta do LEX: cerca de 0,09 GB x US$ 10 = US$ 0,90 por mês, mais processador e tráfego quase nulos.
  Mesmo com o dobro da memória fica em torno de US$ 2, dentro dos US$ 5.
- Dorme só depois de 5 a 10 minutos sem tráfego de SAÍDA. O LEX lê o Telegram o tempo todo, então
  não dorme. O Render, ao contrário, parou o LEX em 26/12 por 2h38 mesmo com visitas a cada 5 min.
- Limites: se os US$ 5 acabarem, para até o mês seguinte; não deixa escolher o país (o Diário continua
  precisando da leitura por São Paulo); sem domínio próprio (fica um endereço .up.railway.app).
- Conta nova pode cair num "teste limitado", com a saída de rede restrita, conforme a idade e o uso da
  conta do GitHub. O ensaio abaixo mostra isso antes da troca: se o batimento não chegar ao banco ou o
  Telegram não for alcançado, a conta está restrita e não trocamos.

## O que mudou no código (sem mudar nada no LEX que está no ar)
- `lib/hospedagem.js`: endereço público, commit e "estou em produção" valem no Render e no Railway.
- `lex-servidor.js`: o endereço do servidor que as telas usam fica numa linha só.
  Trocar de hospedagem = mudar essa linha; aparelhos com o endereço antigo guardado passam a usar o novo.
- `lib/modo-ensaio.js` (variável `LEX_ENSAIO=1`): cópia de teste que lê o banco, mas não grava nada
  (só uma linha de controle `LEX_ENSAIO_STATUS` na tabela config), não lê nem manda mensagens no
  Telegram (só pergunta "quem é o robô", que não atrapalha o LEX no ar) e não chama a IA.

## Ensaio: a cópia de teste (o Render continua ligado)
Variáveis no Railway (só os nomes; os valores são os mesmos do Render):
- `SUPABASE_URL`, `SUPABASE_KEY`
- `LEX_ENSAIO` = `1`
- `TELEGRAM_TOKEN` (opcional: só para conferir que o Telegram é alcançado)
- Se existirem no Render: `LEX_ESCRITORIO_ID`, `LEX_TENANCY_REQUIRED`, `LEX_DB_MODE`, `LEX_DATABASE_URL`
Não colocar no ensaio: `ANTHROPIC_KEY`, `EVOLUTION_*`, `LEX_SMTP_*`, `BREVO_API_KEY`, `MERCADOPAGO_*`.

Como conferir de fora (sem abrir o Railway): a cada 4 minutos a cópia grava em `config.LEX_ENSAIO_STATUS`
a hora, os processos lidos, a memória e se alcançou o Telegram. Buracos maiores que 10 minutos = dormiu.
Deixar rodando 24 horas.

## A troca (só com o sim do titular)
1. No Railway: copiar as demais variáveis do Render e apagar `LEX_ENSAIO`.
2. No mesmo momento, suspender o lex-juridico no Render (Suspend, não Delete): dois servidores lendo o
   mesmo Telegram brigam pelas mensagens.
3. Em `lex-servidor.js`: `LEX_API_URL` = endereço do Railway e o do Render em `LEX_SERVIDORES_ANTIGOS`. Publicar.
4. Variável do repositório `LEX_SERVIDOR_URL` (rotina do GitHub) e o monitor do UptimeRobot: endereço novo.
5. Conferir: /health/versao mostra "railway", entrada nas telas, 16 processos, Telegram respondendo.

## Voltar ao Render
1. No Railway: apagar `TELEGRAM_TOKEN` ou parar o serviço.
2. No Render: Resume no lex-juridico.
3. Em `lex-servidor.js`: `LEX_API_URL` de volta para https://lex-juridico.onrender.com e lista de antigos vazia. Publicar.
O Render fica suspenso (sem apagar) por pelo menos uma semana depois da troca, para essa volta.
