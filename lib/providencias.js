'use strict';
// =====================================================================
// O QUE FAZER COM CADA PUBLICAÇÃO (leitura por regra, sem IA e sem gasto)
// ---------------------------------------------------------------------
// O Diário traz centenas de publicações por mês. Para quem trabalha, o que importa não é o número do
// processo: é o que aconteceu, o que precisa ser feito e até quando. Este arquivo lê o texto por regra
// e diz as três coisas. Tudo aqui é proposta: a tela escreve "leitura automática", o advogado confere
// no texto, e nada vira prazo, tarefa ou mensagem sem o toque dele.
//
// Grupos: tempo     = tem data de hoje em diante
//         abrir     = o Diário avisou, mas não trouxe o dia ou o teor: só vendo no processo
//         conferir  = a data já passou, ou não há prazo escrito: ver se foi cumprido
//         dinheiro  = RPV, precatório, cálculo e depósito, com ou sem data
//         tribunal  = a vez é do juiz ou da outra parte
//         ciencia   = só aviso, sem nada a fazer (o único que pode ser marcado em lote)
// Na dúvida a regra não escolhe "ciência": manda ler.
// =====================================================================
const {cleanText,prazoDepende}=require('./deadline-suggestion');
const Calendar=require('./forensic-calendar');

const GRUPOS=Object.freeze(['tempo','abrir','conferir','dinheiro','tribunal','ciencia']);
const plano=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/\s+/g,' ');
const br=d=>d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4);
const iso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))?String(v):null;

// Recurso contra sentença e acórdão quando o texto não diz o prazo. Juizado: Lei 9.099/1995, art. 42
// (10 dias), em dias úteis (art. 12-A). Procedimento comum: CPC, art. 1.003, § 5º (15 dias).
const ehJuizado=c=>/juizado|jef|recurso (inominado|civel)|turmas? recursa/.test(c);

// Eventos do eproc: o Diário só traz o nome do evento, sem o teor.
const EVENTOS=[
  [/^pericia (designada|remarcada|redesignada)/,{id:'pericia_sem_data',titulo:'Perícia marcada: falta ver o dia no processo',passo:'Abrir o processo, anotar dia, hora e local e avisar o cliente',abrir:true,correr:true}],
  [/^audiencia/,{id:'audiencia_sem_data',titulo:'Audiência marcada: falta ver o dia no processo',passo:'Abrir o processo, anotar dia, hora e local e avisar o cliente',abrir:true,correr:true}],
  [/^laudo/,{id:'laudo',titulo:'Laudo juntado',passo:'Ler o laudo e decidir se impugna ou pede esclarecimento',abrir:true}],
  [/^proposta de conciliacao/,{id:'acordo',titulo:'Proposta de acordo da outra parte',passo:'Mostrar ao cliente e responder no processo',abrir:true,mensagem:'acordo'}],
  [/^contestacao/,{id:'replica',titulo:'Contestação apresentada',passo:'Ler e responder à contestação',abrir:true}],
  [/^impugnacao ao cumprimento/,{id:'impugnacao',titulo:'Impugnação ao cumprimento',passo:'Responder e conferir a conta da outra parte',grupo:'dinheiro',abrir:true}],
  [/requisicao de pagamento.*(paga|liberada)/,{id:'pagamento',titulo:'Dinheiro liberado',passo:'Avisar o cliente e conferir o saque',grupo:'dinheiro',mensagem:'pagamento'}],
  [/^(?!remetidos os autos.*origem|juntada de certidao)./,{id:'sem_teor',titulo:'Algo foi juntado, sem o teor no Diário',passo:'Abrir o processo e ver o que foi juntado',abrir:true}],
  [/./,{id:'andamento',titulo:'Andamento interno do tribunal',passo:'Nada a fazer',grupo:'ciencia'}]
];

// Quem recorreu: 'nos', 'outra' ou null (não deu para saber: o cartão diz para conferir, e nunca que ganhou).
function quemRecorreu(s,classe,cliente){
  const nome=String(cliente?.chave||'');
  if(nome.length>4)for(const m of s.matchAll(/(recorrente|agravante|apelante|embargante|recorrid[oa]|agravad[oa]|apelad[oa]|embargad[oa])(?:\([a-z]\))?(?:\(s\))? ?[:-] ?(.{4,80})/g))if(m[2].replace(/[^a-z0-9 ]/g,' ').replace(/ +/g,' ').trim().startsWith(nome))return/ente$|ante$/.test(m[1])?'nos':'outra';
  if(/recurso|apelacao|agravo/.test(classe)&&cliente?.polo==='P')return'outra';
  if(/recorrente ?: ?(instituto nacional|uniao|caixa)|recurso (inominado )?(interposto )?(d[oa]|pel[oa]) (inss|uniao|reu|parte re\b|instituto)/.test(s))return'outra';
  if(cliente?.polo==='A'&&/recurso (inominado )?(interposto )?(da|pela) (parte )?autora/.test(s))return'nos';
  if(/recorrente ?: ?(?!instituto nacional|uniao|caixa)[a-z ]{4,60}\(autor/.test(s))return'nos';
  if(/^recurso|^apelacao|^agravo/.test(classe)&&cliente?.polo==='A')return'nos';
  return null;
}
const NEGOU=/neg[ao]\w*[^.]{0,30}provimento|desprovid|improvid/;
// Despacho que põe o processo para andar: manda citar, marca perícia e já fala do que vem depois.
const INICIO=/\bcite-se\b|citacao do (inss|reu)|citad\w+ e intimad\w+|cite-se e intime-se|vale como mandado de citacao|proceda-se a citacao|determino a citacao/;
// Acórdão de verdade, e não sentença que cita acórdão.
const ACORDAO=/(turma|camara)[^.]{0,200}(decidiu|acorda)|\bacordao (a|o|vistos)\b|art\. 932,? (inciso )?i[iv]/;
// Cada tribunal avisa do sigilo com uma frase; o texto do ato não vem.
const emSigilo=s=>String(s||'').length<500&&/processo (sob|em) (sigilo|segredo)|processo sigiloso|os arquivos da intimacao nao foram publicados/.test(plano(s));
// A ordem importa: a primeira que servir vale.
const REGRAS=[
  [s=>emSigilo(s),{id:'sigilo',titulo:'Processo em sigilo: o Diário não traz o texto',passo:'Abrir os autos no tribunal (PJe ou eproc) para ver o prazo',abrir:true}],
  [s=>/disponibilidade do credito|deposito de rpv|deposito d[ae] requisicao|credito da rpv para saque|disponive(l|is) para (saque|levantamento)/.test(s),{id:'pagamento',semPrazo:true,titulo:'Dinheiro depositado',passo:'Avisar o cliente e conferir o saque',grupo:'dinheiro',mensagem:'pagamento'}],
  [(s,c)=>c.ato==='pericia',{id:'pericia',titulo:'Perícia marcada',passo:'Avisar o cliente do dia, da hora e do que levar',mensagem:'pericia'}],
  [(s,c)=>c.ato==='audiencia',{id:'audiencia',titulo:'Audiência marcada',passo:'Avisar o cliente e as testemunhas',mensagem:'audiencia'}],
  [(s,c)=>c.ato==='sessao',{id:'julgamento',titulo:'Julgamento do recurso marcado',passo:'Decidir se pede sustentação oral ou preferência'}],
  // A Central de Perícias manda procurar o dia no próprio processo.
  [(s,c)=>!c.marcada&&/(data, (o )?horario e (o )?local|data e (o )?horario)[^.]{0,80}consultad[^.]{0,40}(evento|processo)|ciencia da pericia designada/.test(s),{id:'pericia_sem_data',titulo:'Perícia marcada: falta ver o dia no processo',passo:'Abrir o processo, anotar dia, hora e local e avisar o cliente',abrir:true,correr:true,semPrazo:true}],
  [(s,c)=>c.tipo.startsWith('pauta'),{id:'julgamento',titulo:'Julgamento do recurso na pauta',passo:'Decidir se pede sustentação oral ou preferência'}],
  [(s,c)=>c.tipo.startsWith('ata')&&/nega\w* provimento/.test(s)&&c.quem==='outra',{id:'ata_favor',titulo:'Julgamento: recurso da outra parte negado',passo:'Aguardar a publicação do acórdão',grupo:'tribunal'}],
  [(s,c)=>c.tipo.startsWith('ata')&&/nega\w* provimento/.test(s)&&c.quem==='nos',{id:'ata_contra',titulo:'Julgamento: nosso recurso foi negado',passo:'Aguardar o acórdão e já decidir se recorre',grupo:'tribunal'}],
  [(s,c)=>c.tipo.startsWith('ata'),{id:'ata',titulo:'Resultado do julgamento do recurso',passo:'Ler o resultado e aguardar o acórdão',grupo:'tribunal'}],
  [(s,c)=>c.tipo.startsWith('lista')||/processo (foi )?distribuido por sorteio/.test(s),{id:'distribuicao',titulo:'Processo distribuído',passo:'Nada a fazer',grupo:'ciencia'}],
  [s=>/migracao do processo|certidao de migracao/.test(s),{id:'migracao',titulo:'Processo mudou de sistema',passo:'Nada a fazer',grupo:'ciencia'}],
  // Quem deve é o cliente (ou o próprio escritório): intimado para pagar no cumprimento de sentença.
  [(s,c)=>/para pagar o debito|pagamento voluntario/.test(s)&&/(devedora?|executad[oa])[^.]{0,160}(intimad|pagar)|intim\w+[^.]{0,60}(devedor|executad)/.test(s)&&c.cliente?.polo==='P',{id:'pagar',titulo:'Cobrança contra o cliente: prazo para pagar',passo:'Decidir se paga ou contesta a conta'}],
  [s=>/(efetuar|comprov\w+|realizar|promover)[^.]{0,60}(deposito|recolhimento|pagamento)[^.]{0,60}(honorarios[^.]{0,20}peri|custas|preparo)/.test(s),{id:'depositar',titulo:'O juiz mandou depositar um valor',passo:'Conferir o valor no texto, depositar e juntar o comprovante'}],
  [(s,c)=>!/juizado|inominado/.test(c.classe)&&/(perito|pericia)/.test(s)&&/assistentes? tecnicos?/.test(s)&&/quesitos/.test(s)&&/nomeio|saneamento|saneador|saneado|defiro[^.]{0,80}pericia|357/.test(s),{id:'saneador',titulo:'O juiz organizou as provas e deferiu perícia',passo:'Mandar quesitos, indicar assistente técnico e conferir o que mais foi pedido'}],
  [s=>/pericia (social|socioeconomica)[^.]{0,200}|perit[ao] social/.test(s)&&/entrar em contato|data oportuna/.test(s)&&/assistente social/.test(s)&&!/cite-se/.test(s),{id:'pericia_social',titulo:'Perícia social em casa, sem dia marcado',passo:'Conferir endereço e telefone no processo e avisar o cliente da visita',abrir:true,semPrazo:true,mensagem:'visita'}],
  [s=>/instrucao concentrada/.test(s)&&/adesao|aderir|adere|manifest/.test(s)&&/expressamente|interesse/.test(s)&&!/emend\w+ (a |da )?(peticao )?inicial no prazo|documentos faltantes/.test(s),{id:'instrucao',titulo:'Convite para a instrução concentrada',passo:'Decidir se adere: troca a audiência por vídeo e documentos'}],
  [s=>/\bhomologo\b(?! os calculos)[^.]{0,80}|homologa-se|ante a concordancia do autor/.test(s)&&/acordo|transacao|conciliacao/.test(s),{id:'acordo_homologado',titulo:'Acordo homologado',passo:'Avisar o cliente, ver o destaque dos honorários e acompanhar a RPV',grupo:'dinheiro',mensagem:'acordo_homologado'}],
  [s=>!/\bjulgo\b/.test(s)&&/requisicao de pagamento expedida|preenchimento do ?(\(a\))? ?(precatorio|rpv)|(minuta|inteiro teor|conferencia) d[aeo]s? (rpv|requisic|precatorio)|teor d[ao] (requisic|precatorio|rpv)/.test(s),{id:'rpv_conferir',titulo:'RPV ou precatório para conferir',passo:'Conferir valor, nome e honorários antes do envio',grupo:'dinheiro'}],
  [s=>/(apresent\w+|junt\w+)[^.]{0,60}(planilha|calculos|memoria de calculo)|inicio (ao|do) cumprimento/.test(s)&&/parte autora|exequente|requerente/.test(s)&&!/julgo[^.]{0,60}procedente/.test(s)&&!/apresente o inss|intime-se o inss para[^.]{0,40}apresent/.test(s),{id:'calculos',titulo:'Hora de apresentar a conta',passo:'Fazer o cálculo e juntar no processo',grupo:'dinheiro'}],
  [s=>/expeca-se[^.]{0,60}(rpv|requisic\w+|precatorio)/.test(s)&&!/julgo/.test(s),{id:'rpv_expedir',titulo:'O juiz mandou expedir o pagamento',passo:'Acompanhar a expedição e conferir os honorários',grupo:'dinheiro'}],
  [s=>/satisfeita a obrigacao|art\. ?924,? (inciso )?ii/.test(s)&&/extin/.test(s),{id:'execucao_paga',titulo:'Execução encerrada por pagamento',passo:'Conferir se tudo foi pago antes de arquivar',grupo:'dinheiro'}],
  [s=>/embargos/.test(s)&&/(neg[ao]\w*|dar)[^.]{0,20}provimento|rejeit|acolh/.test(s)&&/embargos de declaracao[^.]{0,120}$|embargos[^.]{0,60}(acolh|rejeit|provimento|provid)|(acolh|rejeit|provimento)\w*[^.]{0,40}embargos/.test(s)&&/sentenca|acordao/.test(s)&&!/julgo/.test(s),{id:'embargos',titulo:'Embargos decididos',passo:'Decidir se recorre: o prazo do recurso voltou a correr',recurso:true,soLei:true}],
  [s=>!ACORDAO.test(s)&&/julgo[^.]{0,40}improcedente/.test(s)&&!/procedente em parte|parcialmente procedente/.test(s),{id:'sentenca_contra',titulo:'Sentença contra o cliente',passo:'Decidir se recorre e avisar o cliente',recurso:true,soLei:true,mensagem:'sentenca_contra'}],
  [s=>!ACORDAO.test(s)&&/parcialmente procedente|procedentes? em parte/.test(s)&&/julgo/.test(s),{id:'sentenca_parcial',titulo:'Sentença a favor em parte',passo:'Decidir se recorre do que faltou',recurso:true,soLei:true}],
  [s=>!ACORDAO.test(s)&&/julgo[^.]{0,40}procedente/.test(s),{id:'sentenca_favor',depois:'tribunal',titulo:'Sentença a favor',passo:'Conferir os termos antes do prazo de recurso e avisar o cliente',recurso:true,soLei:true,mensagem:'sentenca_favor'}],
  [s=>!ACORDAO.test(s)&&/(julgo extint|extingo)[^.]{0,80}sem (resolucao|julgamento|resolver|exame)|indefiro a (peticao )?inicial|sem resolver o merito/.test(s),{id:'extinto',titulo:'Processo extinto sem julgar o pedido',passo:'Decidir se recorre ou se entra de novo',recurso:true,soLei:true}],
  [(s,c)=>ACORDAO.test(s)&&NEGOU.test(s)&&c.quem==='outra',{id:'acordao_favor',titulo:'Recurso da outra parte negado',passo:'Avisar o cliente e acompanhar o trânsito',grupo:'tribunal'}],
  [(s,c)=>ACORDAO.test(s)&&NEGOU.test(s)&&c.quem==='nos',{id:'acordao_contra',titulo:'Nosso recurso foi negado',passo:'Decidir se cabe novo recurso. Embargos: 5 dias',recurso:15,soLei:true,mensagem:'sentenca_contra'}],
  [s=>ACORDAO.test(s)&&/provimento|provid/.test(s),{id:'acordao',titulo:'Recurso julgado',passo:'Ler o acórdão e decidir o próximo passo',recurso:15,soLei:true}],
  [s=>/(vista|manifest\w+|intim\w+)[^.]{0,200}proposta de (acordo|conciliacao)/.test(s)&&!INICIO.test(s),{id:'acordo',titulo:'Proposta de acordo da outra parte',passo:'Mostrar ao cliente e responder no processo',mensagem:'acordo'}],
  [s=>/relacionad\w+(\(a\))? a pericia/.test(s),{id:'pericia_sem_teor',titulo:'Ato sobre a perícia, sem o teor no Diário',passo:'Abrir o processo, ver se marca o dia e avisar o cliente',abrir:true}],
  [s=>/instrucao concentrada/.test(s)&&/adesao|adere|manifest/.test(s)&&!/com a manifestacao do inss/.test(s),{id:'instrucao',titulo:'Convite para a instrução concentrada',passo:'Decidir se adere: troca a audiência por vídeo e documentos'}],
  [s=>INICIO.test(s)&&!/emend\w+ (a |da )?(peticao )?inicial/.test(s),{id:'inicio',titulo:'O processo começou a andar',passo:'Ler o despacho: pode ter perícia, documento ou prazo nosso no meio'}],
  [s=>/emend\w+|sob pena de (indeferimento|extincao)|regulariz\w+ (a )?(inicial|representacao)/.test(s),{id:'emenda',titulo:'O juiz pediu para completar a ação',passo:'Juntar o que falta: sem isso o processo pode ser extinto',mensagem:'documentos'}],
  [s=>/(vista|manifest\w+|ciencia|intim\w+)[^.]{0,120}(contestacao)[^.]{0,60}laudo|laudo[^.]{0,60}contestacao/.test(s),{id:'replica_laudo',titulo:'Contestação e laudo para responder',passo:'Ler os dois e se manifestar'}],
  [s=>/(vista|manifest\w+|ciencia|intim\w+)[^.]{0,140}laudo|laudo (pericial )?(desfavoravel|juntado|apresentado)/.test(s),{id:'laudo',titulo:'Laudo para se manifestar',passo:'Ler o laudo e decidir se impugna ou pede esclarecimento'}],
  [s=>/contrarrazoes/.test(s)&&/(intime-se|intimacao|vista|apresent\w+)[^.]{0,120}contrarrazoes/.test(s),{id:'contrarrazoes',titulo:'A outra parte recorreu',passo:'Apresentar as contrarrazões'}],
  [s=>/apresent\w+[^.]{0,40}o inss|intime-se o inss para|vista ao (reu|inss)/.test(s)&&!/parte autora|exequente (para|deve)|\bautor[a]? (para|deve)/.test(s.replace(/\bautora? ?:/g,' ')),{id:'vez_do_inss',titulo:'O juiz mandou a outra parte cumprir',passo:'Acompanhar se cumpre no prazo',grupo:'tribunal'}],
  [s=>/(vista|manifest\w+|replica)[^.]{0,120}contestacao|para replica/.test(s)&&!/com a manifestacao do inss/.test(s),{id:'replica',titulo:'Contestação para responder',passo:'Ler e responder à contestação'}],
  [s=>/indefiro[^.]{0,80}(tutela|urgencia|cautelar|liminar)/.test(s),{id:'liminar_negada',titulo:'Pedido urgente negado, processo segue',passo:'Decidir se recorre da decisão e aguardar a contestação',grupo:'tribunal',recurso:true,soLei:true,depois:'tribunal'}],
  [s=>/sobrest|suspens\w+ d[oe] processo|suspendo o (feito|processo)/.test(s),{id:'suspenso',titulo:'Processo suspenso',passo:'Aguardar o tribunal retomar',grupo:'tribunal'}],
  [s=>/conclus\w+ para sentenca/.test(s)&&!/manifest|vista|intime-se a parte autora/.test(s),{id:'conclusos',titulo:'Processo esperando sentença',passo:'Aguardar',grupo:'tribunal'}],
  [s=>/retorno dos autos|requeir\w+[^.]{0,30}(entender|de direito)/.test(s),{id:'retorno',titulo:'O processo voltou da instância de cima',passo:'Pedir o cumprimento ou o que couber'}],
  [s=>/arquiv\w+[^.]{0,40}(autos|feito|processo)|baixa e arquiv/.test(s)&&!/oportunamente|apos/.test(s),{id:'arquivamento',titulo:'Processo indo para o arquivo',passo:'Conferir se não falta receber nada'}],
  [s=>/vista|manifest\w+|intime-se a parte autora|apresent\w+|esclarec\w+/.test(s),{id:'manifestar',titulo:'O juiz pediu manifestação',passo:'Ler o texto e responder no processo'}],
  [s=>/remessa para ciencia do despacho|integra do despacho\/decisao podera ser consultada/.test(s),{id:'sem_teor',titulo:'Decisão sem o texto no Diário',passo:'Abrir no tribunal e ler a decisão',abrir:true}],
  [s=>/acerca do\(a\) ato|atos processuais existentes|ultima peca processual/.test(s),{id:'sem_teor',titulo:'Intimação sem o teor no Diário',passo:'Abrir no tribunal e ler o ato',abrir:true}],
  [()=>true,{id:'ler',titulo:'Publicação para ler',passo:'Ler o texto e decidir'}]
];

// Perícia, audiência ou sessão: o que está escrito perto da data marcada.
function atoDaData(s,data){
  if(!data)return null;
  const [a,m,d]=data.split('-'),i=s.search(new RegExp(d+'[./-]'+m+'[./-]'+a));
  const perto=(i<0?s:s.slice(Math.max(0,i-220),i+60)).replace(/sala de audiencias/g,'');
  const onde=[['pericia',/pericia|exame medico/g],['audiencia',/audiencia/g],['sessao',/sessao|pauta de julgamento/g]].map(([k,r])=>[k,Math.max(-1,...[...perto.matchAll(r)].map(x=>x.index))]).filter(x=>x[1]>=0).sort((x,y)=>y[1]-x[1]);
  return onde[0]?.[0]||null;
}
// Hora e local da data marcada, lidos do texto original. O que não estiver escrito fica nulo: a
// mensagem ao cliente diz que falta, em vez de inventar.
function horaELocal(texto,data){
  if(!data)return{hora:null,local:null};
  const [a,m,d]=data.split('-'),i=texto.search(new RegExp(d+'[./-]'+m+'[./-]'+a));if(i<0)return{hora:null,local:null};
  const depois=texto.slice(i+10,i+420),h=/^[^.;]{0,30}?\b(\d{1,2})\s*(?::|h)\s*(\d{2})?\s*(?:min|:\d{2}|h|horas)?/i.exec(depois.replace(/^\s*(?:,|às|as|a partir das)?\s*/i,' '));
  const hora=h&&Number(h[1])<24&&(h[2]||/h/i.test(h[0]))?String(h[1]).padStart(2,'0')+':'+(h[2]||'00'):null;
  const l=/(?:a ser realizad[ao] (?:perante [^,;]{3,60},? )?n[ao](?: seguinte endere[çc]o:)?|realizad[ao] (?:de forma presencial\s*,?\s*)?n[ao]|local:|no endere[çc]o)\s+(.{8,240})/i.exec(depois);
  // Vai até o fim da frase; "Rua Dr. João" e "nº 596" não terminam frase.
  const fim=l?l[1].search(/(?<!\b(?:Dra?|Sra?|Av|Ed|Qd|Lt|Cel|Prof|Pres|Eng|n|nº|art))[.;](?=\s|$)|\s+(?:ATEN[ÇC][ÃA]O|OBS|As partes)\b/):-1;
  const local=l?(fim>=0?l[1].slice(0,fim):l[1]).replace(/\s+/g,' ').replace(/\s+,/g,',').trim():null;
  return{hora:hora==='00:00'?null:hora,local};
}

// Pendência antiga que a decisão mais nova encerrou: não se cobra resposta à proposta depois do acordo
// homologado, nem réplica depois da sentença. Prazo ainda aberto nunca é encerrado por regra.
const ENCERRA=/^(sentenca_|extinto$|acordo_homologado$|execucao_paga$|acordao|ata)/,ENCERRAVEL=/^(acordo|laudo|replica|replica_laudo|emenda|inicio|pericia|pericia_sem_teor|pericia_social|audiencia|instrucao|manifestar|saneador)$/;
const superada=(velha,nova)=>ENCERRAVEL.test(velha.regra)&&ENCERRA.test(nova.regra)&&!(velha.data&&!velha.passou);
function conta({dias,row}){
  if(!iso(row?.data_disponibilizacao))return null;
  try{
    const p=Calendar.proposeDjenDeadline({regime:/^TRT/.test(String(row.tribunal||''))?'clt':'cpc',dias,data_disponibilizacao:row.data_disponibilizacao,tribunal:row.tribunal||null,feriados:[],calendario_verificado:false});
    return[p.due_at_seguro,p.due_at_proposto].filter(iso).sort()[0]||null;
  }catch{return null}
}

// row = linha do Diário; item = o que djen-tratamento já leu dela (prazo proposto, avisos, data marcada).
// De quem é cada prazo do texto. O despacho que põe o processo para andar já escreve o prazo do perito, do
// INSS e o que só começa com o laudo na mão: nenhum deles corre hoje para o escritório.
const NOSSO=/parte autora|\bautora?\b|exequente|requerente|as partes|partes (acerca|terao)|embargante|credor|recorrente|advogado|destaque|honorarios contratuais|fica a parte/g;
const DELES=/\binss\b|\breu\b|parte re\b|a re\b|perit[oa]\b|autarquia|uniao|fazenda|demandad[oa]|executad[oa]|requerid[oa]|ceab|ministerio publico|laudo(\(s\)|s)?, que devera ocorrer|aperfeicoamento|limite|dcb sera/g;
const SO_DEPOIS=/laudo|parecer(es)? pericia|contestac|proposta de acordo|audiencia de conciliacao|replica|ambos os laudos/;
function prazosNossos(row,regra){
  const c=Array.isArray(row?.prazo_sugestao?.candidates)?row.prazo_sugestao.candidates:[];
  return c.filter(x=>{
    const t=plano(x.trecho||''),meio=t.length/2,perto=r=>[...t.matchAll(r)].map(m=>m.index).sort((a,b)=>Math.abs(a-meio)-Math.abs(b-meio))[0],i=perto(new RegExp('\\b0?'+x.dias+'\\b[^.;]{0,24}dias','g'))??perto(/\bdias/g)??t.length,antes=t.slice(0,i);
    const ult=r=>Math.max(-1,...[...antes.matchAll(r)].map(m=>m.index));
    if(ult(DELES)>ult(NOSSO))return false;
    if(!/^(inicio|pericia|audiencia|emenda|instrucao)/.test(regra))return true;
    const frase=antes.slice(antes.lastIndexOf('. ')+1)+t.slice(antes.length,antes.length+70).split('. ')[0];
    return!SO_DEPOIS.test(frase);
  });
}
// O dia que o Diário não trouxe e o escritório anotou depois de ver no processo: a perícia ou audiência passa
// a valer como marcada, com aviso, ordem e resumo iguais aos das outras.
function comDiaAnotado(v,dia,{hoje}){
  if(!dia||!iso(dia.data)||!/^(pericia|audiencia)/.test(v.regra))return v;
  const id=v.regra.split('_')[0],modelo=REGRAS.map(r=>r[1]).find(r=>r.id===id),passou=dia.data<hoje,ehPericia=id==='pericia';
  return{...v,regra:id,titulo:passou?(ehPericia?'Perícia: o dia já passou':'Audiência: o dia já passou'):modelo.titulo,passo:passou?(ehPericia?'Conferir se o cliente foi à perícia e se o laudo saiu':'Conferir como foi a audiência'):modelo.passo,
    grupo:passou?'conferir':'tempo',abrir:false,correr:false,mensagem:id,data:dia.data,data_tipo:id,dias:null,pela_lei:false,passou,outro_passou:null,outra_parte:false,varios_prazos:false,hora:dia.hora||null,local:dia.local||null,anotado:true};
}
// O cliente do lado de quem foi processado: sentença que nega o pedido é a favor dele.
const TROCA={sentenca_contra:'sentenca_favor',sentenca_favor:'sentenca_contra'};
function lerProvidencia(row={},item={},{hoje,cliente=null}={}){
  const texto=cleanText(row.texto||''),s=plano(texto),classe=plano(row.classe||'')+' '+s.slice(0,200);
  // "O ato refere-se ao(s) seguinte(s) evento(s): Evento 74 - 12/11/2026 - LAUDO...": vale o mais importante.
  const lista=/seguintes? eventos?: ?(evento \d+ - .*)/.exec(s),eventos=lista?[...lista[1].matchAll(/evento (\d+) - [\d/]+ - (.*?)(?= evento \d+ - |$)/g)].map(m=>[EVENTOS.findIndex(([r])=>r.test(m[2].trim())),Number(m[1])]).filter(e=>e[0]>=0).sort((a,b)=>a[0]-b[0]||b[1]-a[1]):[];
  const marcada=iso(item.data_marcada),ctx={tipo:plano(row.tipo),ato:atoDaData(s,marcada),marcada,classe:plano(row.classe),cliente,quem:null};ctx.quem=quemRecorreu(s,ctx.classe,cliente);
  let regra=eventos.length?EVENTOS[eventos[0][0]][1]:REGRAS.find(([f])=>f(s,ctx))[1];
  if(cliente?.polo==='P'&&!/recurso|apelacao|agravo/.test(ctx.classe)){
    if(TROCA[regra.id])regra=REGRAS.map(r=>r[1]).find(r=>r.id===TROCA[regra.id]);
    if(regra.id==='execucao_paga')regra={id:'execucao_paga',titulo:'Cobrança contra o cliente encerrada por pagamento',passo:'Aguardar a baixa',grupo:'tribunal'};
  }
  // Sessão virtual: "com início às 00:00 de 10/12/2026 e fim às 23:59 de 17/12/2026".
  const sessao=regra.id==='julgamento'&&!marcada&&/(?:inicio|sessao|dia|periodo)[^.;]{0,90}?(\d{2})\/(\d{2})\/(20\d{2})/.exec(s);
  const datas=[],por=(data,tipo,mais={})=>{if(iso(data))datas.push({data,tipo,...mais})};
  if(marcada)por(marcada,ctx.ato||'data');
  if(sessao)por(sessao[3]+'-'+sessao[2]+'-'+sessao[1],'sessao');
  const nossoPrazo=!['vez_do_inss','ata_favor','ata_contra','ata','acordao_favor'].includes(regra.id);
  if(nossoPrazo&&!regra.semPrazo){
    if(!regra.soLei&&item.prazo_proposto)por([item.prazo_proposto,item.prazo_seguro].filter(iso).sort()[0],'prazo',{dias:item.dias_prazo||null});
    else if(!regra.soLei&&item.prazos_no_texto?.length&&!item.depende_de_outro_ato){
      const meus=[...new Set(prazosNossos(row,regra.id).map(c=>c.dias))],todos=meus.length||regra.id==='inicio'||regra.grupo==='dinheiro'?meus:item.prazos_no_texto;
      for(const dias of todos)por(conta({dias,row}),'prazo',{dias,varios:todos.length>1});
    }
    else if(regra.recurso&&!marcada){const dias=typeof regra.recurso==='number'?regra.recurso:/recurso|apelacao|agravo/.test(plano(row.classe))?15:ehJuizado(classe)?10:15;por(conta({dias,row}),'recurso',{dias,pela_lei:true})}
  }
  // "Cite-se o INSS para contestar em 30 dias": o prazo é da outra parte. Só vale para o despacho que
  // manda citar; nos demais a data continua à vista, com o aviso de conferir de quem é.
  const trecho=plano(item.trecho||''),daOutra=/\binss\b|\breu\b|autarquia|contesta/.test(trecho)&&!/parte autora|\bautor[a]?\b|exequente|as partes/.test(trecho);
  if(daOutra&&regra.id==='inicio')datas.splice(0,datas.length,...datas.filter(d=>d.tipo!=='prazo'));
  // O dia da perícia ou da audiência já passou: o que resta é conferir. Quesito e rol de testemunhas não
  // têm mais uso, então o prazo deles não segura o cartão em "dá tempo".
  const atoPassou=['pericia','audiencia'].includes(regra.id)&&marcada&&marcada<hoje;
  if(atoPassou)datas.splice(0,datas.length,...datas.filter(d=>d.data===marcada));
  datas.sort((a,b)=>a.data<b.data?-1:1);
  const futuras=datas.filter(d=>d.data>=hoje),passadas=datas.filter(d=>d.data<hoje),quando=futuras[0]||passadas[passadas.length-1]||null;
  const agora=(item.alertas||[]).some(a=>a==='prazo_em_horas'||a==='cumprir_ja');
  let grupo;
  if(futuras.length&&regra.grupo!=='ciencia')grupo='tempo';
  else if(regra.depois&&passadas.length)grupo=regra.depois;
  else if(regra.grupo)grupo=regra.grupo;
  else if(regra.id==='inicio'&&!datas.length&&item.prazos_no_texto?.length)grupo='tribunal';
  else if(item.depende_de_outro_ato&&!passadas.length)grupo='tribunal';
  else grupo=!passadas.length&&regra.abrir?'abrir':'conferir';
  const {hora,local}=horaELocal(texto,marcada);
  const outroPassou=quando&&quando.data>=hoje&&quando.tipo==='prazo'?passadas.filter(d=>d.tipo==='prazo').pop()?.data||null:null;
  return{regra:regra.id,outro_passou:outroPassou,titulo:atoPassou?(regra.id==='pericia'?'Perícia: o dia já passou':'Audiência: o dia já passou'):regra.titulo,evento:eventos[0]?.[1]||null,passo:atoPassou?(regra.id==='pericia'?'Conferir se o cliente foi à perícia e se o laudo saiu':'Conferir como foi a audiência'):regra.id==='julgamento'&&passadas.length&&!futuras.length?'Ver no processo como foi o julgamento':regra.id==='inicio'&&grupo==='tribunal'?'Nada agora. Acompanhar a marcação da perícia ou a resposta da outra parte':grupo==='tribunal'&&item.depende_de_outro_ato&&!regra.grupo?'O prazo parece começar só depois de outro ato. Acompanhar':regra.passo,grupo,
    abrir:regra.abrir===true,correr:regra.correr===true,agora,mensagem:regra.mensagem||null,
    data:quando?.data||null,data_tipo:quando?.tipo||null,dias:quando?.dias||null,pela_lei:quando?.pela_lei===true,passou:!!quando&&quando.data<hoje,
    outras_datas:datas.filter(d=>d!==quando).map(d=>({data:d.data,tipo:d.tipo,dias:d.dias||null})),outra_parte:daOutra&&quando?.tipo==='prazo'&&!regra.soLei,varios_prazos:datas.some(d=>d.varios),hora,local};
}

// Rascunho para o cliente com os dados da publicação. Quem manda é o advogado, depois de ler: o LEX não
// envia. O que o Diário não trouxe aparece entre colchetes, para ser completado antes.
function rascunho(tipo,{nome,processo,data,hora,local,levar,antes}={}){
  const quem=String(nome||'').trim().split(/\s+/)[0],ola='Olá'+(quem?', '+quem.charAt(0).toUpperCase()+quem.slice(1).toLowerCase():'')+'. Aqui é do escritório.',n=processo?' (número '+processo+')':'';
  const dia=data?br(data):'[dia]',h=hora||'[hora]',onde=local||'[endereço]';
  const t={
    pericia:'Sua perícia foi marcada para '+dia+', às '+h+', em '+onde+n+'. Leve '+(levar?.length?levar.slice(0,-1).join(', ')+(levar.length>1?' e ':'')+levar[levar.length-1]:'documento com foto e todos os exames, laudos e receitas')+'. Chegue '+(antes?antes+' minutos antes':'antes do horário')+': quem falta pode perder o processo. Pode confirmar que recebeu?',
    audiencia:'Sua audiência foi marcada para '+dia+', às '+h+', em '+onde+n+'. Leve documento com foto e avise as testemunhas. Pode confirmar que recebeu?',
    pagamento:'O tribunal avisou que o valor do seu processo foi liberado'+n+'. Antes de ir ao banco, fale com a gente para combinarmos o saque e os documentos.',
    acordo:'Chegou uma proposta de acordo no seu processo'+n+'. Precisamos conversar antes de responder. Qual o melhor horário para falarmos?',
    acordo_homologado:'O juiz confirmou o acordo do seu processo'+n+'. Agora o tribunal prepara o pagamento. Avisamos quando o valor for liberado.',
    sentenca_favor:'Saiu a sentença do seu processo'+n+', a seu favor. Ainda pode haver recurso da outra parte. Avisamos sobre os próximos passos.',
    sentenca_contra:'Saiu uma decisão no seu processo'+n+' e ela não foi favorável. Precisamos conversar sobre o recurso. Qual o melhor horário para falarmos?',
    visita:'A Justiça marcou uma perícia social no seu processo'+n+'. A assistente social pode ligar ou ir à sua casa nos próximos dias. Atenda, mostre os documentos da família e as contas da casa. Seu endereço e telefone continuam os mesmos?',
    documentos:'O juiz pediu documentos no seu processo'+n+'. Faltam: [documentos]. Pode mandar por aqui o quanto antes?'
  }[tipo];
  return t?ola+' '+t:null;
}
module.exports={emSigilo,superada,comDiaAnotado,GRUPOS,lerProvidencia,rascunho,horaELocal,atoDaData,plano,prazoDepende};
