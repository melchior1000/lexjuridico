'use strict';
const crypto=require('node:crypto');
const {decodificarHtml}=require('./texto-html');
const Calendar=require('./forensic-calendar');
// 2 (13/10/2026): o calendário passou a pular os feriados nacionais; sugestões antigas são refeitas.
// 3 (12/12/2026): calendário do tribunal (Justiça Federal, TJDFT, TJMG) e data segura.
// 4 (25/12/2026): publicação de 7 a 20 de janeiro vale na data dela (forensic-calendar.js).
// 5 (25/12/2026): reconhece número por extenso e as redações comuns; avisa o que não calcula
// (hora, mês, data marcada, ordem imediata) e o que muda a conta (em dobro, sucessivo, sem número).
// 6 (27/12/2026): sem IA, a regra do tribunal (regimeDaLista) também vale para a proposta gravada. Antes ela
// era gravada sem data, e a tela, que não refaz o que já está gravado, mostrava "sem prazo calculado".
const SUGGESTION_VERSION=6;

function cleanText(value){return decodificarHtml(value||'').replace(/\s+/g,' ').trim()}
function sourceHash(communication={}){
  return crypto.createHash('sha256').update([
    cleanText(communication.texto),
    String(communication.data_disponibilizacao||''),
    String(communication.tribunal||''),
    String(communication.tipo||'')
  ].join('|'),'utf8').digest('hex');
}
function excerpt(text,start,end,window=120){const a=Math.max(0,start-window),b=Math.min(text.length,end+window);return cleanText(text.slice(a,b))}
// ── Achar o prazo no texto ────────────────────────────────────────────────────────────────
// Até 25/12/2026 só era visto o número colado em "dias" ("prazo de 15 dias"). A redação comum dos
// atos ("no prazo de 15 (quinze) dias", "em cinco dias", "vista por 10 (dez) dias") passava em
// branco e a intimação ficava sem proposta. Agora: acha todo "N dias", aceita o número por extenso
// e decide pelo que vem ANTES dele, na mesma frase. Na dúvida fica como candidato: quem escolhe é
// a IA e quem confirma é o advogado. Deixar de mostrar um prazo é pior do que mostrar um a mais.
const EXTENSO=Object.freeze({um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10,onze:11,doze:12,treze:13,quatorze:14,catorze:14,quinze:15,
  dezesseis:16,dezessete:17,dezoito:18,dezenove:19,vinte:20,trinta:30,quarenta:40,cinquenta:50,sessenta:60,setenta:70,oitenta:80,noventa:90,cem:100,cento:100});
// Tira o acento letra a letra: o texto comparável tem o mesmo comprimento do original.
const semAcento=s=>[...String(s||'')].map(ch=>{const b=ch.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();return b.length===ch.length?b:ch}).join('');
// Cada tribunal avisa do sigilo com uma frase; o texto do ato não vem. Sem texto não há data, e sem data não é sem risco.
const emSigilo=s=>String(s||'').length<500&&/processo (sob|em) (sigilo|segredo)|processo sigiloso|os arquivos da intimacao nao foram publicados/.test(semAcento(s).replace(/\s+/g,' '));
const semTexto=row=>{if(!row||row.texto===undefined)return false;const t=cleanText(row.texto);return t.length<8||emSigilo(t)};
// O texto diz que alguém é intimado pessoalmente, ou pelo sistema do tribunal: o prazo pode contar de outro dia, que o
// Diário não mostra. Não muda conta nenhuma: só impede de mostrar a data como certa. "Não haverá intimação pessoal" não entra.
const OUTRA_CONTAGEM=[/\b(?:a partir|conta\w*|inicio|flui\w*|correr\w*)\b[^.;]{0,60}\b(?:intimacao|citacao|ciencia|notificacao) pessoal/,/\b(?:intim(?:e|em|ar|o|ada|ado)(?:-se)?|cite(?:m)?-se|notifique(?:m)?-se)\b[^.;]{0,60}\bpessoalmente\b/,
  /\bintim(?:e|em|ar|o|ada|ado|acao|em-se|e-se)\b[^.;:]{0,40}\b(?:eletronicamente|pelo (?:portal|sistema)|via (?:portal|sistema)|no (?:portal|painel))\b/,/\bciencia (?:expressa|tacita|eletronica|no sistema|no portal)\b/];
function contaDeOutroDia(texto){const t=semAcento(cleanText(texto)).replace(/\s+/g,' ');return OUTRA_CONTAGEM.some(r=>r.test(t))}
const PALAVRA=Object.keys(EXTENSO).join('|'),POR_EXTENSO='(?:'+PALAVRA+')(?:\\s+e\\s+(?:'+PALAVRA+'))*';
const NUMERO='(?:(\\d{1,3})(?:\\s*\\(\\s*[a-z\\s]{2,40}\\s*\\))?|('+POR_EXTENSO+')(?:\\s*\\(\\s*\\d{1,3}\\s*\\))?)';
function valorDe(digitos,extenso){
  if(digitos)return Number(digitos);
  return String(extenso||'').split(/\s+e\s+/).reduce((n,p)=>n+(EXTENSO[p.trim()]||0),0);
}
const LIGACAO=/(?:\bprazos?\b[^.;]{0,60}|\bem(?:\s+ate)?|\bdentro\s+(?:de|em)|\b(?:por|de)\s+mais|\bpor|\bate|\b(?:tem|tera|terao|dispoem?|dispora|disporao)(?:\s+(?:o\s+prazo\s+)?(?:de|ate))?)\s*:?\s*$/;
const ATO=/\b(?:prazos?|intim\w*|cit[ea]\w*|manifest\w*|dig(?:a|am)\b|apresent\w*|junt\w*|emend\w*|recolh\w*|comprov\w*|compl[ei]\w*|especifi\w*|cumpr\w*|respond\w*|respost\w*|contest\w*|impugn\w*|recorr\w*|recurs\w*|contrarraz\w*|replica\w*|embarg\w*|pag(?:ar|ue|uem|amento)\b|deposit\w*|regulariz\w*|inform\w*|esclare\w*|requeir\w*|requer\w*|provid\w*|promov\w*|indic\w*|vista\b|falar?\b|faculto|concedo|defiro|assino|memoriais|alegacoes|quesitos|purg\w*|desocup\w*|entreg\w*|devolv\w*|a\s+parte\b|as\s+partes\b)/;
// Contagem que não é prazo da parte: tempo passado, limite de multa, pena, suspensão do processo.
const NAO_E_PRAZO=/(?:\bha\s+(?:mais\s+de\s+|cerca\s+de\s+)?|\batrasos?\s+(?:de\s+|superior(?:es)?\s+a\s+|por\s+)?|\bultimos\s+|\bapos\s+|\bpassados\s+|\bdecorridos\s+|\blimitad[ao]s?\s+a\s+|\blimite\s+de\s+|\bmaximo\s+de\s+|\bpenas?\s+de\s+|\bprisao\s+(?:de\s+|por\s+)|\bferias\s+de\s+)$/;
const SUSPENSAO=/\b(?:suspend\w*|suspens\w*|sobrest\w*|arquiv\w*|aguard[ea]\w*)\b(?![^.;]*\b(?:intim\w*|manifest\w*|apresent\w*|dig(?:a|am)|junt\w*|cumpr\w*|comprov\w*)\b)[^.;]*$/;
// Onde a frase começa: ponto final seguido de maiúscula, ou ponto e vírgula. "art. 5" não corta.
function comecoDaFrase(original,ate){
  const antes=original.slice(0,ate);let ini=0;
  for(const m of antes.matchAll(/[.!?]\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ])|;\s*/g)){
    if(/\b(?:art|arts|n|no|fl|fls|inc|dr|dra|exmo|sr|sra|proc|rel|min|des)$/i.test(antes.slice(0,m.index)))continue;
    ini=m.index+m[0].length;
  }
  return Math.max(ini,ate-260);
}
function achados(raw,unidade){
  const plano=semAcento(raw),out=[];
  const re=new RegExp('(?<![\\w.,/-])'+NUMERO+'\\s*'+unidade,'g');
  for(const m of plano.matchAll(re)){
    const valor=valorDe(m[1],m[2]);if(!valor)continue;
    const inicio=comecoDaFrase(raw,m.index),antes=plano.slice(inicio,m.index),depois=plano.slice(m.index+m[0].length,m.index+m[0].length+160).split(/[.;]\s/)[0];
    if(NAO_E_PRAZO.test(antes)||SUSPENSAO.test(antes))continue;
    if(!LIGACAO.test(antes)||!(ATO.test(antes)||ATO.test(depois)))continue;
    out.push({valor,m,inicio,fim:m.index+m[0].length});
  }
  return out;
}
function explicitDeadlineCandidates(text){
  const raw=String(text||''),out=[],seen=new Set();
  for(const {valor:dias,m,inicio,fim} of achados(raw,'dias?(?!\\s*-?\\s*multa)(?:\\s*(uteis|corridos|consecutivos|continuos))?\\b')){
    if(dias<1||dias>365)continue;
    const modo=/corridos|consecutivos|continuos/.test(m[3]||'')?'corridos':m[3]?'uteis':'nao_informado';
    const key=dias+'|'+modo+'|'+cleanText(raw.slice(inicio,fim)).toLowerCase();
    if(seen.has(key))continue;seen.add(key);
    out.push({index:out.length,dias,modo,trecho:excerpt(raw,m.index,fim)});
  }
  return out.slice(0,12);
}
// O que o LEX não calcula, ou que muda a conta, mas não pode calar. A ordem é a da urgência: o
// primeiro da lista é o que vai na frente nos avisos.
const ALERTAS=Object.freeze({
  prazo_em_horas:'Há prazo em HORAS nesta intimação. O LEX não calcula hora: leia o texto agora.',
  cumprir_ja:'A intimação fala em cumprir de imediato ou com urgência. Veja agora se a ordem é para a sua parte.',
  prazo_com_data:'A intimação marca uma data final. Confira o texto e anote a data no processo.',
  ato_com_data:'A intimação marca audiência, perícia ou comparecimento. Confira o dia e a hora e avise o cliente.',
  prazo_em_meses:'Há prazo em MESES nesta intimação. O LEX não calcula mês: confira o texto e informe a data.',
  prazo_em_dobro:'A intimação fala em prazo EM DOBRO. A data proposta é a do prazo simples, a mais cedo: confira se a dobra vale para a sua parte.',
  prazo_sucessivo:'O prazo é SUCESSIVO, uma parte depois da outra. A data proposta é a de quem fala primeiro, a mais cedo: confira a vez da sua parte.',
  prazo_sem_numero:'A intimação fala em prazo sem dizer quantos dias. Confira o prazo da lei para o ato e informe a data.',
  sem_texto:'O Diário não mostrou o texto: abra os autos no tribunal hoje, porque pode haver prazo correndo.'
});
const MESES=Object.freeze({janeiro:1,fevereiro:2,marco:3,abril:4,maio:5,junho:6,julho:7,agosto:8,setembro:9,outubro:10,novembro:11,dezembro:12});
const DATA='(\\d{1,2})(?:[/.-](\\d{1,2})[/.-](\\d{4})|\\s*[oº]?\\s+de\\s+('+Object.keys(MESES).join('|')+')\\s+de\\s+(\\d{4}))(?!\\d)';
// Ordem dirigida a alguém. "Foi atendido imediatamente" é narrativa e não entra.
const ORDEM=/\b(?:intim(?:e|em|o|ada|ado|adas|ados|acao)\b|cit(?:e|em|ada|ado)\b|cumpr(?:a|am|ir|imento)\b|determino|ordeno|defiro|dever(?:a|ao)\b|proced(?:a|am)\b|promov(?:a|am)\b|comprov(?:e|em)\b|restabele(?:ca|cam|cer)\b|suspend(?:a|am)\b|liber(?:e|em)\b|retir(?:e|em)\b|abstenha|apresent(?:e|em)\b|junt(?:e|em)\b|forneca|entregue-se|desocup(?:e|em)\b|manifest(?:e|em)\b|sob\s+pena)/;
const ATO_MARCADO=/\b(?:audiencias?|sessao|pericias?|pericial|exame|comparec\w*|inspecao|vistoria|leil(?:ao|oes)|hasta|praca)\b/;
const MARCAR=/\b(?:design\w*|redesign\w*|agend\w*|marc(?:o|a|ada|ado|adas|ados)\b|comparec(?:a|am|er|imento)\b|realizar-se|sera\b|serao\b|ocorrera|fica\w*|para\s+o\s+dia|dias?\s*:?\s*$|\bdata(?:\s+d[ao]\s+\w+)?\s*:\s*$|\bpracas?\s+em\s*$)/;
// Data final do prazo: "até 10/02/2027", "prazo: 10/02/2027", "o prazo termina em 10/02/2027".
const FIM_DO_PRAZO=/\b(?:prazo(?:\s+final|\s+fatal|\s+limite)?|(?:vencimento|termino|fim)\s+do\s+prazo|data\s+limite|prazo\s+(?:termina|vence|encerra(?:-se)?|se\s+encerra|expira|finda)(?:\s+no\s+dia|\s+em)?)\s*:?\s*$/;
const ATE_A_DATA=/\bate(?:\s+(?:o\s+)?(?:proximo\s+)?dia|\s+a\s+data(?:\s+de)?)?\s*:?\s*$/;
// Data que mede dinheiro ou fato passado, não prazo.
const CONTA_VALOR=/\b(?:juros|corre(?:cao|cao\s+monetaria)|atualiz\w*|parcelas?|vencid\w*|apresentou|juntou|cumpriu|pagou|recolheu)\b[^.;]*$/;
function dataIso(m){
  const d=Number(m[1]),mes=Number(m[2])||MESES[m[4]],ano=Number(m[3]||m[5]),x=new Date(Date.UTC(ano,mes-1,d));
  return mes>=1&&mes<=12&&x.getUTCDate()===d&&x.getUTCMonth()===mes-1?x.toISOString().slice(0,10):null;
}
function alertasDePrazo(text,{desde=null,temDias=false}={}){
  const raw=String(text||''),plano=semAcento(raw),out=[];
  const por=(alerta,ini,fim,mais={})=>{if(!out.some(x=>x.alerta===alerta))out.push({alerta,trecho:excerpt(raw,ini,fim),...mais})};
  // Narrativa ("o pagamento foi feito em 12 horas") não é ordem.
  const ordem=x=>!/\b(?:foi|foram|fora)\s+\w+\s+em\s*$/.test(plano.slice(x.inicio,x.m.index));
  const h=achados(raw,'(?:horas?|hs?)\\b').find(ordem);
  if(h)por('prazo_em_horas',h.m.index,h.fim);
  // Mais de 6 meses costuma ser parcela, contrato ou pena, não prazo da parte.
  const mes=achados(raw,'mes(?:es)?\\b').find(x=>x.valor<=6&&ordem(x));
  if(mes)por('prazo_em_meses',mes.m.index,mes.fim);
  const frase=(i,n)=>{const ini=comecoDaFrase(raw,i);return{ini,antes:plano.slice(ini,i),depois:plano.slice(i+n,i+n+160).split(/[.;]\s/)[0]}};
  for(const m of plano.matchAll(/\b(?:imediatamente|de\s+imediato|imediato\s+cumprimento|cumprimento\s+imediato|incontinenti|com\s+urgencia|em\s+regime\s+de\s+urgencia)\b/g)){
    const f=frase(m.index,m[0].length);
    if(ORDEM.test(f.antes+' '+m[0]+' '+f.depois)&&!/\b(?:foi|foram|fora)\s+\w+\s*$/.test(f.antes)){por('cumprir_ja',m.index,m.index+m[0].length);break}
  }
  for(const m of plano.matchAll(new RegExp('(?<![\\d/.-])'+DATA,'g'))){
    const iso=dataIso(m);if(!iso||(desde&&iso<desde))continue;
    const f=frase(m.index,m[0].length),fim=m.index+m[0].length;
    if(SUSPENSAO.test(f.antes))continue;
    // "até o dia 10/02/2027" pede ordem na frase; data de audiência ou perícia pede marcação.
    if(FIM_DO_PRAZO.test(f.antes))por('prazo_com_data',m.index,fim,{data:iso});
    else if(ATE_A_DATA.test(f.antes)){
      if((ATO.test(f.antes)||ATO.test(f.depois))&&!CONTA_VALOR.test(f.antes))por('prazo_com_data',m.index,fim,{data:iso});
    }else if(ATO_MARCADO.test(f.antes+' '+f.depois)&&MARCAR.test(f.antes))por('ato_com_data',m.index,fim,{data:iso});
  }
  // "Em dobro" só interessa quando fala do prazo: restituição e preparo em dobro ficam de fora.
  const dobro=/\bprazos?\s+(?:processua(?:l|is)\s+)?em\s+dobro\b|\bem\s+dobro\s*,?\s+(?:[oa]s?\s+)?prazos?\b|\bprazos?\b[^.;]{0,60}\bdias?(?:\s+(?:uteis|corridos))?\s*,?\s*(?:\(?ja\s+)?(?:contad[oa]s?\s+|computad[oa]s?\s+)?em\s+dobro\b|\bdias?(?:\s+uteis)?\s*,?\s*\(?\s*(?:ja\s+)?(?:contad[oa]s?\s+)?em\s+dobro\b/.exec(plano);
  if(dobro)por('prazo_em_dobro',dobro.index,dobro.index+dobro[0].length);
  const suc=/\bprazos?\s+(?:\w+\s+(?:e\s+)?)?sucessivos?\b|\bsucessivamente\b(?=[^.;]{0,60}\bdias?\b)|\bdias?\s+sucessivos?\b/.exec(plano);
  if(suc)por('prazo_sucessivo',suc.index,suc.index+suc[0].length);
  if(!temDias&&!out.length){
    const s=/\b(?:no|em|dentro\s+do)\s+prazo\s+(?:legal|da\s+lei|de\s+lei|cabivel|recursal|de\s+recurso|assinalado|fixado|estabelecido|concedido|remanescente|restante)\b|\bprazo\s+comum\b(?![^.;]{0,40}\d)/.exec(plano);
    if(s)por('prazo_sem_numero',s.index,s.index+s[0].length);
  }
  const ordemDe=Object.keys(ALERTAS);
  return out.sort((a,b)=>ordemDe.indexOf(a.alerta)-ordemDe.indexOf(b.alerta));
}
const brData=iso=>iso.slice(8,10)+'/'+iso.slice(5,7)+'/'+iso.slice(0,4);
// Texto do aviso para o advogado, já com a data quando a intimação a traz.
const textoDoAlerta=a=>(ALERTAS[a.alerta]||'')+(a.data?' Data lida: '+brData(a.data)+'.':'');
// Compatível com o uso antigo: só o mais urgente.
const alertaDePrazo=(text,opcoes)=>alertasDePrazo(text,opcoes)[0]||null;
function defaultRegime(communication={}){
  const tribunal=String(communication.tribunal||'').toUpperCase();
  if(/^TRT|TRABALH/.test(tribunal))return'clt';
  return'unknown';
}
function parseAiJson(raw){
  const text=String(raw||'').trim();
  const match=text.match(/\{[\s\S]*\}/);
  if(!match)throw new Error('IA não devolveu JSON de prazo.');
  const data=JSON.parse(match[0]);
  return data&&typeof data==='object'?data:{};
}
async function chooseCandidateWithAi({text,candidates,communication,aiAnalyze}={}){
  if(!candidates.length)return{status:'sem_prazo_explicito',candidate:null,regime:'unknown',confidence:1};
  if(typeof aiAnalyze!=='function'){
    // O mesmo prazo escrito mais de uma vez (no cabeçalho e no despacho) é um prazo só.
    const modo=c=>c.modo==='corridos'?'corridos':'uteis',iguais=candidates.every(c=>c.dias===candidates[0].dias&&modo(c)===modo(candidates[0]));
    return{status:'candidato_sem_ia',candidate:iguais?candidates[0]:null,regime:defaultRegime(communication),confidence:0};
  }
  const payload=await aiAnalyze({
    text:cleanText(text).slice(0,18000),
    candidates:candidates.map(c=>({index:c.index,dias:c.dias,modo:c.modo,trecho:c.trecho})),
    tribunal:communication?.tribunal||null,
    tipo:communication?.tipo||null
  });
  const parsed=typeof payload==='string'?parseAiJson(payload):payload;
  const rawIndex=parsed?.candidate_index;
  if(rawIndex===null||rawIndex===undefined||rawIndex==='')return{status:'ambigua',candidate:null,regime:'unknown',confidence:Number(parsed?.confidence)||0};
  const idx=Number(rawIndex);
  if(!Number.isInteger(idx)||idx<0||idx>=candidates.length)return{status:'ambigua',candidate:null,regime:'unknown',confidence:Number(parsed?.confidence)||0};
  const candidate=candidates[idx];
  const regime=['cpc','clt'].includes(String(parsed?.regime||'').toLowerCase())?String(parsed.regime).toLowerCase():defaultRegime(communication);
  const confidence=Math.max(0,Math.min(1,Number(parsed?.confidence)||0));
  const cited=cleanText(parsed?.trecho||'');
  if(cited&&!cleanText(text).includes(cited))return{status:'ia_sem_ancora',candidate:null,regime:'unknown',confidence};
  return{status:'selecionado',candidate,regime,confidence,justificativa:cleanText(parsed?.justificativa||'').slice(0,800)};
}
// Sem IA e sem advogado olhando, só se conta prazo em dias úteis do CPC quando o tribunal
// é cível ou federal e nada no texto indica matéria penal, eleitoral ou militar.
const PENAL=/\b(?:acao penal|inquerito policial|codigo de processo penal|cpp|crimes?|criminal|denunciad[oa]s?|reus? presos?|execucao penal|habeas corpus|ministerio publico denunciou)\b/;
function regimeDaLista(communication={}){
  const padrao=defaultRegime(communication);
  if(padrao!=='unknown')return padrao;
  if(!/^(?:TJ[A-Z]{2,3}|TRF\d|STJ)$/.test(String(communication.tribunal||'').toUpperCase()))return'unknown';
  // "Juizado Especial Cível e Criminal" é o nome da vara, não a matéria.
  const plano=semAcento(cleanText(communication.texto)).replace(/civel e criminal/g,'civel');
  return PENAL.test(plano)?'unknown':'cpc';
}
// "Após o laudo, intime-se a parte autora por 5 dias": o prazo ainda não começou.
const DEPENDE=/\bapos (?:a |o |os |as )?(?:juntada|transito|realizacao|entrega|apresentacao|laudo|contestacao)|com (?:o transito|a juntada|a vinda|a apresentacao)|\bhavendo\b|formulada proposta|oferecida proposta|devera intimar|secretaria intime|nao sendo possivel|ato continuo|elaborados os calculos|sendo apresentad|interpost[oa] |interposicao|comprovada a /;
function prazoDepende(trecho){
  const frase=semAcento(trecho).split(/\d{1,3}\s*(?:\([^)]*\)\s*)?dias?/)[0].split(/[.;]\s/).pop();
  return DEPENDE.test(frase)&&!/tendo em vista/.test(frase);
}
// "Dentro do prazo de cinco dias", "cessação fixada em 120 dias" e "até 2 dias antes da sessão"
// contam o que já houve ou medem outra coisa: não são o prazo da parte.
function prazoNarrado(trecho){
  const t=semAcento(trecho),m=/\d{1,3}\s*(?:\([^)]*\)\s*)?dias?|\b(?:dois|tres|cinco|dez|quinze|vinte|trinta)\s+dias/.exec(t);
  if(!m)return false;
  return /(?:dentro do prazo(?: legal)? de|fixad[oa] em|(?:mais|menos) de)\s*$/.test(t.slice(0,m.index))||/^\s*(?:uteis\s+)?antes\b/.test(t.slice(m.index+m[0].length));
}
async function buildDeadlineSuggestion({communication,aiAnalyze,feriados=[],calendarioVerificado=false,regimeSemIa=null}={}){
  const text=cleanText(communication?.texto),source_hash=sourceHash(communication);
  if(!text)return{suggestion_version:SUGGESTION_VERSION,status:'sem_texto',legal_truth:false,source_hash};
  const candidates=explicitDeadlineCandidates(text);
  let chosen,ai_error=null;
  try{
    chosen=await chooseCandidateWithAi({text,candidates,communication,aiAnalyze});
  }catch(error){
    ai_error=cleanText(error?.message||'Falha no provedor de IA').slice(0,500);
    chosen=await chooseCandidateWithAi({text,candidates,communication,aiAnalyze:null});
  }
  if(regimeSemIa&&chosen.status==='candidato_sem_ia'){
    chosen={...chosen,regime:regimeSemIa};
    if(chosen.candidate&&prazoDepende(chosen.candidate.trecho))chosen={...chosen,candidate:null,status:'depende_de_outro_ato'};
    else if(chosen.candidate&&prazoNarrado(chosen.candidate.trecho))chosen={...chosen,candidate:null};
  }
  // O alerta vale também quando há prazo em dias: a mesma intimação pode trazer uma ordem em horas.
  const lidos=alertasDePrazo(text,{desde:/^\d{4}-\d{2}-\d{2}/.test(String(communication?.data_disponibilizacao||''))?String(communication.data_disponibilizacao).slice(0,10):null,temDias:candidates.length>0});
  const aviso=lidos[0]||null,textos=lidos.map(textoDoAlerta),marcada=lidos.map(a=>a.data).filter(Boolean).sort()[0]||null;
  const extra=aviso?{alerta:aviso.alerta,alertas:lidos.map(a=>a.alerta),...(marcada?{data_marcada:marcada}:{})}:{};
  if(!chosen.candidate)return{suggestion_version:SUGGESTION_VERSION,...chosen,legal_truth:false,source_hash,...(regimeSemIa&&/^(candidato_sem_ia|depende_de_outro_ato)$/.test(chosen.status)?{sem_ia:true}:{}),ai_error,candidates,
    ...(aviso?{...extra,trecho:aviso.trecho,avisos:textos}:{})};
  const c=chosen.candidate,sem_ia=regimeSemIa&&chosen.status==='candidato_sem_ia'?{sem_ia:true}:{};
  let proposta=null,calendarError=null;
  if(c.modo!=='corridos'&&['cpc','clt'].includes(chosen.regime)&&communication?.data_disponibilizacao){
    try{
      proposta=Calendar.proposeDjenDeadline({
        regime:chosen.regime,dias:c.dias,data_disponibilizacao:communication.data_disponibilizacao,
        tribunal:communication?.tribunal||null,feriados,calendario_verificado:calendarioVerificado===true
      });
    }catch(error){calendarError=error.message}
  }
  return{
    suggestion_version:SUGGESTION_VERSION,status:proposta?'proposta_calculada':chosen.status,
    legal_truth:false,source_hash,...sem_ia,dias:c.dias,modo:c.modo,regime:chosen.regime,confidence:chosen.confidence,
    trecho:c.trecho,justificativa:chosen.justificativa||null,ai_error,
    due_at_proposto:proposta?.due_at_proposto||null,
    due_at_seguro:proposta?.due_at_seguro||null,
    tribunal:proposta?.tribunal||null,
    data_publicacao_proposta:proposta?.data_publicacao||null,
    termo_inicial_proposto:proposta?.termo_inicial||null,
    calendario_verificado:proposta?.calendario_verificado===true,
    ...extra,
    avisos:[...textos,...(proposta?.warnings||[])],
    calendar_error:calendarError,
    candidates
  };
}
// O Diário pode informar a data da publicação. Se ela não bate com a calculada (dia útil seguinte à disponibilização),
// o LEX não propõe vencimento: mostra as duas e pede a conferência. Hoje o DJEN não manda essa data.
function divergenciaPublicacao(row){
  const declarada=String(row?.data_publicacao||'').slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(declarada))return null;
  let calculada=null;try{calculada=Calendar.publicacaoDjen(row.data_disponibilizacao,[],row.tribunal||null)}catch{/* sem disponibilização: só a declarada */}
  return calculada===declarada?null:{declarada,calculada};
}
module.exports={contaDeOutroDia,emSigilo,semTexto,divergenciaPublicacao,SUGGESTION_VERSION,regimeDaLista,prazoDepende,cleanText,sourceHash,explicitDeadlineCandidates,alertaDePrazo,alertasDePrazo,textoDoAlerta,ALERTAS,defaultRegime,parseAiJson,chooseCandidateWithAi,buildDeadlineSuggestion};
