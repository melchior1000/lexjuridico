'use strict';
const crypto=require('node:crypto');
const {decodificarHtml}=require('./texto-html');

const DEFAULT_BASE='https://comunicaapi.pje.jus.br/api/v1';
const SUFIXOS=Object.freeze(['','-O','-A','-N','-B','-S','-E']);
const RETRYABLE=new Set([429,500,502,503,504]);

function sleep(ms){return new Promise(r=>setTimeout(r,ms))}
function ymdBrasil(date=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(date)}
function addDaysYmd(ymd,delta){const [y,m,d]=ymd.split('-').map(Number),x=new Date(Date.UTC(y,m-1,d+delta,12));return x.toISOString().slice(0,10)}
function ontemHoje(now=new Date()){const fim=ymdBrasil(now);return{inicio:addDaysYmd(fim,-1),fim}}
function normalizeOab(value){const m=String(value||'').trim().toUpperCase().match(/^(\d+)\s*-?([A-Z])?$/);if(!m)throw new Error('OAB inválida.');return{digits:m[1],suffix:m[2]||''}}
function oabVariants(value){const {digits}=normalizeOab(value);return SUFIXOS.map(s=>digits+s)}
function itemKey(item={}){const id=item.id??item.hash;if(id!=null&&String(id).trim())return String(id);return crypto.createHash('sha256').update([item.numeroProcesso||item.numero_processo||'',item.dataDisponibilizacao||item.data_disponibilizacao||'',item.texto||''].join('|')).digest('hex')}
// Número da comunicação. Se o DJEN mandar uma sem número nem código, ela ganha um a partir do conteúdo: antes era
// descartada em silêncio e o dia ficava dado como lido.
function idDoItem(item={}){const id=[item.id,item.hash].find(x=>x!=null&&String(x).trim());return id!=null?String(id):'sem-numero-'+itemKey(item).slice(0,28)}
// Tira as marcas de HTML, troca os códigos por letra e tira de novo o que só virou marca na troca.
function semMarcas(v){return v.replace(/<\s*(script|style|iframe|object|embed|svg|math|form|base)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi,'').replace(/<\/?[a-z!][^>]*>/gi,' ')}
function sanitizeText(input){return semMarcas(decodificarHtml(String(input||'').replace(/<\s*(script|style|iframe|object|embed|svg|math|form|base)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi,'').replace(/<[^>]+>/g,' '))).replace(/\s+/g,' ').trim()}
function buildUrl({base=process.env.DJEN_BASE||DEFAULT_BASE,numeroOab,ufOab,nomeAdvogado,numeroProcesso,inicio,fim,pagina=1,itensPorPagina=50}){
  const u=new URL(String(base).replace(/\/$/,'')+'/comunicacao');
  // Por OAB (número + UF) ou, como segunda rede, pelo nome do advogado (nomeAdvogado).
  if(numeroProcesso)u.searchParams.set('numeroProcesso',String(numeroProcesso).replace(/\D/g,''));
  else if(nomeAdvogado)u.searchParams.set('nomeAdvogado',String(nomeAdvogado).trim());
  else{u.searchParams.set('numeroOab',numeroOab);u.searchParams.set('ufOab',String(ufOab||'').toUpperCase());}
  u.searchParams.set('dataDisponibilizacaoInicio',inicio);u.searchParams.set('dataDisponibilizacaoFim',fim);
  u.searchParams.set('pagina',String(Math.max(1,pagina)));u.searchParams.set('itensPorPagina',String(Math.min(50,Math.max(1,itensPorPagina))));
  return u;
}
// Passagem por São Paulo (lib/djen-passagem.js), ligada pelo servidor na partida. Só entra quando
// ninguém informou outro endereço (parâmetro ou DJEN_BASE).
let passagemPadrao=null;
function usarPassagem(p){passagemPadrao=p||null}
function erroDaPassagem(raw,status){
  let corpo;try{corpo=JSON.parse(raw)}catch{corpo=null}
  if(status===401)return Object.assign(new Error('Diário: a passagem por São Paulo não reconheceu o servidor do LEX (401).'),{status:401});
  if(corpo?.error==='DJEN_UPSTREAM_ERROR'&&Number(corpo.upstreamStatus)===403)
    return Object.assign(new Error('Diário: o DJEN recusou a leitura também por São Paulo (403).'),{status:403});
  if(corpo?.error==='DJEN_UPSTREAM_ERROR'&&corpo.upstreamStatus)
    return Object.assign(new Error('Diário: o DJEN respondeu '+Number(corpo.upstreamStatus)+' à leitura por São Paulo.'),{status});
  return Object.assign(new Error('Diário: a passagem por São Paulo falhou ('+status+(corpo?.error?', '+String(corpo.error).slice(0,40):'')+').'),{status});
}
async function pagina(args={},deps={}){
  const fetchImpl=deps.fetchImpl||globalThis.fetch;if(typeof fetchImpl!=='function')throw new Error('Cliente HTTP DJEN indisponível.');
  const passagem=deps.passagem!==undefined?deps.passagem:(!args.base&&!process.env.DJEN_BASE?passagemPadrao:null);
  const timeoutMs=Number.isFinite(deps.timeoutMs)?deps.timeoutMs:(passagem?40000:20000),retries=Number.isInteger(deps.retries)?deps.retries:2;
  const url=buildUrl(passagem?{...args,base:passagem.base}:args),oficial=passagem?buildUrl({...args,base:DEFAULT_BASE}):url,headers={Accept:'application/json, text/plain, */*','User-Agent':'LEX-DJEN/1.0'};
  if(deps.gatewayKey||process.env.DJEN_GATEWAY_KEY)headers['x-api-key']=deps.gatewayKey||process.env.DJEN_GATEWAY_KEY;
  let last;
  for(let attempt=0;attempt<=retries;attempt++){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs),requestedAt=new Date().toISOString();
    try{
      if(passagem)headers['x-lex-recibo']=passagem.emitir(url.searchParams);
      const res=await fetchImpl(url,{headers,signal:controller.signal}),raw=await res.text(),respondedAt=new Date().toISOString();
      const daPassagem=passagem&&!res.ok?erroDaPassagem(raw,res.status):null;
      // 401 aqui é a conferência do recibo que não respondeu a tempo (servidor ocupado): vale tentar com recibo novo.
      if(daPassagem?.status===401&&attempt<retries){clearTimeout(timer);await sleep((deps.esperaRecibo??3000)*(attempt+1));continue}
      if(daPassagem&&!RETRYABLE.has(daPassagem.status))throw daPassagem;
      if(RETRYABLE.has(res.status)&&attempt<retries){clearTimeout(timer);await sleep(750*Math.pow(2,attempt));continue}
      if(daPassagem)throw daPassagem;
      if(res.status===403)throw Object.assign(new Error('DJEN 403: use gateway em região brasileira (gru1).'),{status:403});
      if(!res.ok)throw Object.assign(new Error('DJEN HTTP '+res.status),{status:res.status});
      let body;try{body=JSON.parse(raw)}catch{throw new Error('DJEN retornou resposta não JSON.')}
      // Resposta 200 sem a lista (aviso de erro, formato novo) não é "nenhuma publicação": é leitura que falhou.
      if(!body||typeof body!=='object'||!Array.isArray(body.items)||body.erro||body.error||/^(error|erro|fail)/i.test(String(body.status||'')))
        throw new Error('O Diário respondeu sem a lista de publicações.');
      const items=body.items.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)),invalidos=body.items.length-items.length;
      // Sem "count" na resposta, o total é desconhecido (null): a leitura segue pelo tamanho da
      // página. Antes virava o tamanho da 1ª página, e a leitura parava nela.
      const informado=body.count==null||String(body.count).trim()===''?NaN:Number(body.count);
      if(!body.items.length&&body.count!=null&&!(informado>=0))throw new Error('O Diário respondeu sem dizer quantas publicações há.');
      return{invalidos,count:Number.isFinite(informado)&&informado>=0?informado:null,items,audit:{endpoint:oficial.toString(),...(passagem?{via:'sao-paulo'}:{}),request_id:res.headers?.get?.('x-request-id')||crypto.randomUUID(),requested_at:requestedAt,responded_at:respondedAt,status_code:res.status,raw_receipt:raw}};
    }catch(e){last=e;if(attempt<retries&&(!e.status||RETRYABLE.has(e.status))){await sleep(750*Math.pow(2,attempt));continue}throw e}
    finally{clearTimeout(timer)}
  }
  throw last||new Error('DJEN indisponível.');
}
// Lê todas as páginas de UMA busca (uma variante de OAB, ou um nome). Falha FECHADA sem jogar nada
// fora: se o DJEN informa N comunicações (count) e entrega menos — página vazia, página repetida,
// corte por limite —, o que chegou é devolvido (são intimações reais) e a busca vai para
// `incompletas`: quem lê não dá o dia por lido e tenta de novo. A página continua enquanto o count
// disser que há mais, seja qual for o tamanho de página que o DJEN usar.
async function lerBusca(params,rotulo,ctx){
  const {janela,deps,vistos,items,audits,itemAudits,extra}=ctx;
  const maxItems=Number(deps.maxItems||5000),maxPages=Number(deps.maxPages||100);
  // linhas: linhas entregues pelo DJEN que entram na conta do count (inclusive uma comunicação que
  // apareça duas vezes na lista); página cheia sem nada novo é a mesma página devolvida de novo.
  const vistosBusca=new Set();let declarado=null,linhas=0,cortado=false,paginaAnterior=null;
  for(let page=1;page<=maxPages;page++){
    if(items.length>=maxItems){cortado=true;break}
    if(ctx.pages&&deps.interRequestDelayMs!==0)await sleep(Number(deps.interRequestDelayMs||650));
    const r=await pagina({...params,inicio:janela.inicio,fim:janela.fim,pagina:page,itensPorPagina:50,base:deps.base},deps);
    const audit={...r.audit,...extra,pagina:page};
    ctx.pages++;audits.push(audit);
    if(page===1)declarado=r.count;
    if(r.invalidos)ctx.incompletas.push({busca:rotulo,erro:'DJEN: '+r.invalidos+' publicação(ões) vieram ilegíveis para '+rotulo+'. A leitura será repetida.'});
    if(!r.items.length)break;
    let novosNaPagina=0,lidasNaPagina=0;
    const chaves=r.items.map(itemKey),assinatura=chaves.join('\n');
    for(const item of r.items){
      if(items.length>=maxItems){cortado=true;break}
      lidasNaPagina++;
      const key=itemKey(item);
      if(!vistosBusca.has(key)){vistosBusca.add(key);novosNaPagina++}
      if(vistos.has(key))continue;
      vistos.add(key);itemAudits[key]=audit;
      items.push({...item,textoSeguro:sanitizeText(item.texto)});
    }
    // A mesma página de novo (idêntica à anterior, ou cheia sem nada novo): o DJEN não avançou.
    // O count decide, abaixo, se ficou faltando.
    if(!novosNaPagina&&(assinatura===paginaAnterior||r.items.length>=50))break;
    paginaAnterior=assinatura;
    linhas+=lidasNaPagina;
    if(cortado)break;
    if(declarado>0?linhas>=declarado:r.items.length<50)break;
    if(page===maxPages)cortado=true;
  }
  const faltou=declarado>0?linhas<declarado:cortado;
  if(faltou)ctx.incompletas.push({busca:rotulo,informadas:declarado,recebidas:vistosBusca.size,
    erro:'DJEN: leitura incompleta para '+rotulo+' ('+(declarado>0?declarado:'?')+' informada(s), '+vistosBusca.size+' recebida(s)). O que chegou foi guardado; o dia não foi dado como lido e a leitura será repetida.'});
}
function novoContexto(janela,deps,extra){return{janela,deps,vistos:new Set(),items:[],audits:[],itemAudits:{},pages:0,incompletas:[],extra}}
function resultado(ctx){return{items:ctx.items,pagesConsulted:ctx.pages,audits:ctx.audits,itemAudits:ctx.itemAudits,janela:ctx.janela,incompletas:ctx.incompletas}}
async function porOab(numeroOab,ufOab,janela=ontemHoje(),deps={}){
  const ctx=novoContexto(janela,deps);
  // O Diário é lido em sete grafias da OAB. Falha numa delas não joga fora o que as outras trouxeram: o que chegou é
  // guardado e avisado, e o dia fica em aberto até ler tudo. Recusa (401, 403, 429) ou duas falhas seguidas: para.
  let seguidas=0,ultimo=null;
  for(const variant of oabVariants(numeroOab)){
    ctx.extra={numero_oab:variant,uf_oab:String(ufOab).toUpperCase()};
    const busca='a OAB '+variant+'/'+String(ufOab).toUpperCase();
    try{await lerBusca({numeroOab:variant,ufOab},busca,ctx);seguidas=0}
    catch(e){
      ultimo=e;ctx.incompletas.push({busca,erro:e.message});
      if([401,403,429].includes(Number(e?.status))||++seguidas>=2)break;
    }
  }
  if(ultimo&&!ctx.pages)throw ultimo; // nada foi lido: é falha inteira
  return resultado(ctx);
}
// Segunda rede (como fazem AASP e Projuris): busca pelo nome do advogado, para pegar publicação em
// que a OAB veio faltando ou errada. O que vier só por aqui é marcado para conferência (homônimo).
async function porNome(nome,janela=ontemHoje(),deps={}){
  const n=String(nome||'').replace(/\s+/g,' ').trim();
  if(n.length<8||!/\s/.test(n))throw new Error('Nome do advogado incompleto para a busca no DJEN (use nome e sobrenome).');
  const ctx=novoContexto(janela,deps,{nome_advogado:n});
  await lerBusca({nomeAdvogado:n},'o nome "'+n+'"',ctx);
  return resultado(ctx);
}
// Um processo só, pelo número: tudo o que saiu dele no período, seja qual for o advogado intimado.
async function porProcesso(numero,janela=ontemHoje(),deps={}){
  const n=String(numero||'').replace(/\D/g,'');if(n.length!==20)throw new Error('Número do processo incompleto para a busca no DJEN.');
  const ctx=novoContexto(janela,deps,{numero_processo:n});
  await lerBusca({numeroProcesso:n},'o processo '+n,ctx);
  return resultado(ctx);
}
// Advogados intimados que o DJEN lista em cada comunicação (destinatarioadvogados).
function advogadosDoItem(item={}){
  const lista=Array.isArray(item.destinatarioadvogados)?item.destinatarioadvogados:Array.isArray(item.destinatarioAdvogados)?item.destinatarioAdvogados:[];
  return lista.map(x=>x?.advogado||x).filter(a=>a&&typeof a==='object').map(a=>({nome:String(a.nome||'').trim(),oab:String(a.numero_oab??a.numeroOab??'').replace(/\D/g,''),uf:String(a.uf_oab??a.ufOab??'').toUpperCase()}));
}
module.exports={DEFAULT_BASE,SUFIXOS,ymdBrasil,addDaysYmd,ontemHoje,normalizeOab,oabVariants,itemKey,idDoItem,sanitizeText,buildUrl,usarPassagem,pagina,porOab,porNome,porProcesso,advogadosDoItem};
