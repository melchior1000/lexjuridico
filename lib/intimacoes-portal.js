'use strict';
// =====================================================================
// INTIMAÇÕES DO PORTAL DOS TRIBUNAIS, DENTRO DO LEX
// ---------------------------------------------------------------------
// Recebe as intimações de um serviço contratado (hoje lib/fonte-astrea.js), guarda, junta com o Diário, avisa e
// INSISTE até uma pessoa registrar a conferência. Também avisa quando a leitura para.
//
// DESLIGADO DE FÁBRICA: só funciona com LEX_INTIMACOES_DE_FORA=1 E uma fonte autorizada pelo advogado.
//
// Uma fonte é qualquer objeto com:
//   id, nome, ligada(), coletar({desde,ate}) -> {itens,completa,tribunais}, texto(id) (se tiver)
//   item: {id,cnj,numero,tribunal,orgao,avisada_em,aberta,sigilosa,texto,texto_cortado,descartada,prazo_final}
//   tribunais: [{sigla,ok,erro}] quando o serviço diz o estado de cada tribunal; null quando não diz.
//
// Regras (cinto):
//  - o LEX nunca abre intimação: aqui não há chamada para isso, nem no serviço nem no tribunal;
//  - nada some: descartada no serviço, repetida, sem número ou sem data continua na lista até alguém conferir;
//  - só marca como avisada depois que o canal confirmou a entrega;
//  - o dia em que a intimação "abre sozinha" (10 dias corridos, Lei 11.419/2006, art. 5º, § 3º) é estimativa contada
//    da data que o serviço informa. Não é o fim do prazo, e a mensagem diz isso;
//  - prazo só entra quando a pessoa escreve a data.
// =====================================================================
const {ligado,juntar}=require('./intimacoes-de-fora');
const {tribunalDoCnj}=require('./tribunal-do-cnj');
const {ymdSP}=require('./data-brasil');
const KEY='lex_intimacoes_portal',DIAS_JANELA=31,GUARDA_CONFERIDA=60,TEXTO=500;
const HORA=3600e3,INTERVALO=2*HORA,INSISTE_URGENTE=3*HORA,INSISTE_COMUM=20*HORA,FALHA_AVISA=5*HORA,REPETE_FALHA=20*HORA;
const PODE=new Set(['admin','advogado']),VE=new Set(['admin','advogado','secretaria']);
const ACOES={prazo:'conferida, com prazo',sem_prazo:'conferida, sem prazo para nós',nao_e_nosso:'não é nossa'};
const erro=(m,status=400)=>Object.assign(new Error(m),{status});
const mais=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*864e5).toISOString().slice(0,10);
const entre=(a,b)=>Math.round((Date.parse(b+'T12:00:00Z')-Date.parse(a+'T12:00:00Z'))/864e5);
const diaOk=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))&&!Number.isNaN(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
const br=d=>d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4);
const mascara=d=>/^\d{20}$/.test(d||'')?d.replace(/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/,'$1-$2.$3.$4.$5.$6'):null;
const semCpf=t=>String(t||'').replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g,'[CPF]').replace(/(\bCPF\b\D{0,12})\d{11}\b/gi,'$1[CPF]');
const horaSP=d=>Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(d));

// O que a tela, o Telegram e os lembretes mostram, calculado na hora.
function situacao(x,agora){
  const hoje=ymdSP(agora),abre=x.aberta===false&&x.avisada_em?mais(x.avisada_em,10):null,falta=abre?entre(hoje,abre):null,semTexto=!String(x.texto||'').trim();
  const abriuAgora=!!x.abriu_em&&agora.getTime()-Date.parse(x.abriu_em)<2*864e5;
  const urgente=x.sigilosa||semTexto||!x.avisada_em||abriuAgora||(falta!==null&&falta<=3);
  const frase=x.aberta===true?'Já foi aberta: o prazo pode estar correndo. Confira a data na certidão.'
    :x.aberta!==false?'O serviço não disse se já foi aberta. Confira no tribunal.'
    :!abre?'Ainda não foi aberta. Veio sem a data: confira no tribunal.'
    :falta<0?'Pela conta de dez dias, abriu sozinha em '+br(abre)+': o prazo pode estar correndo.'
    :falta===0?'Se ninguém abrir, abre sozinha HOJE, e o prazo começa.'
    :'Ainda não foi aberta. Abre sozinha em '+br(abre)+' ('+(falta===1?'falta 1 dia':'faltam '+falta+' dias')+'), e aí o prazo começa.';
  return{abre_sozinha_em:abre,falta,urgente,sem_texto:semTexto,frase};
}
const quem=x=>x.processo||x.cnj_formatado||x.numero||'processo sem número';
const linha=x=>'- '+(x.sigilosa?'SIGILOSA. ':'')+quem(x)+(x.processo&&x.cnj_formatado?' ('+x.cnj_formatado+')':'')+', '+(x.tribunal||'tribunal não informado')+(x.avisada_em?', de '+br(x.avisada_em):'')+'\n  '+x.frase+(x.no_diario?' Também saiu no Diário (nº '+x.no_diario+').':'')+(x.processo?'':x.cnj_formatado?' Processo fora do LEX.':'');
const RODAPE='O LEX não abriu nenhuma: abrir é ato do advogado e dá ciência. O aviso volta até alguém registrar a conferência.';

function createIntimacoesPortal({records,processStore=null,fontes=[],diario=async()=>[],avisar=async()=>false,anotarPrazo=null,env=process.env,now=()=>new Date(),log=()=>{}}={}){
  if(!records?.read||!records?.change)throw new Error('Intimações do portal sem banco.');
  let rodando=false,relogio=null,primeiro=null;
  const ativo=()=>ligado(env);
  const ler=async()=>{const v=(await records.read(KEY))?.value||{};return{...v,itens:v.itens||{},fontes:v.fontes||{}}};
  const mudar=f=>records.change(KEY,c=>f({...(c||{}),itens:{...(c?.itens||{})},fontes:{...(c?.fontes||{})}}));
  const daFonte=id=>fontes.find(f=>f.id===id)||null;
  async function fichas(){
    const por=new Map();
    try{for(const p of (await processStore?.read?.())?.processes||[])for(const m of String(p.numero||'').matchAll(/\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}/g)){const d=m[0].replace(/\D/g,'');por.set(d,por.has(d)&&por.get(d)!==p?null:p)}}catch{/* sem carteira: vale o número */}
    return por;
  }

  // ---- Ler o serviço ----
  async function coletarDe(f,agora){
    let r;
    try{r=await f.coletar({desde:mais(ymdSP(agora),-(DIAS_JANELA-1)),ate:ymdSP(agora)});if(!Array.isArray(r?.itens))throw Object.assign(new Error('resposta sem a lista'),{code:'resposta_invalida'})}
    catch(e){
      const code=String(e?.code||'erro');log('[Portal] '+f.nome+': '+code);
      await mudar(c=>{const x=c.fontes[f.id]||{};c.fontes[f.id]={...x,ultima_tentativa:agora.toISOString(),falhando_desde:x.falhando_desde||agora.toISOString(),erro:{code,mensagem:e?.code?String(e.message).slice(0,200):'A leitura falhou.'}};return c});
      return{ok:false,novas:0};
    }
    let novas=0;
    await mudar(c=>{
      novas=0;
      const antes=c.fontes[f.id]||{},tribunais={...(antes.tribunais||{})},em=agora.toISOString();
      for(const i of r.itens){
        if(i?.id==null||i.id==='')continue;
        const k=f.id+':'+i.id,x=c.itens[k],cnj=/^\d{20}$/.test(i.cnj||'')?i.cnj:null,avisada=diaOk(i.avisada_em)?i.avisada_em:null;
        const base={fonte:f.id,id:String(i.id),cnj,numero:i.numero||null,tribunal:i.tribunal||tribunalDoCnj(cnj),orgao:i.orgao||null,avisada_em:avisada,
          aberta:i.aberta===true?true:i.aberta===false?false:null,sigilosa:i.sigilosa===true,texto:semCpf(i.texto).slice(0,TEXTO),texto_cortado:i.texto_cortado===true||String(i.texto||'').length>TEXTO,descartada_no_servico:i.descartada===true,prazo_final:diaOk(i.prazo_final)?i.prazo_final:null};
        if(!x){novas++;c.itens[k]={...base,chave:k,visto_em:em}}
        else{
          // Mudou de data ou de processo: é outra coisa com o mesmo número. A conferência antiga não vale mais.
          const mudou=x.cnj!==base.cnj||x.avisada_em!==base.avisada_em,abriu=x.aberta===false&&base.aberta===true;
          c.itens[k]={...x,...base,...(abriu?{abriu_em:em}:{}),...(mudou?{mudou_em:em}:{}),...((abriu||mudou)&&!x.conferida?{avisada_ao_titular:null}:{}),...(mudou&&x.conferida?{conferida:null,avisada_ao_titular:null}:{})};
        }
        const t=base.tribunal;if(t){const y=tribunais[t]||{};tribunais[t]={...y,ultimo_item:!x||!y.ultimo_item?em:y.ultimo_item}}
      }
      const estado=Array.isArray(r.tribunais)?Object.fromEntries(r.tribunais.filter(t=>t?.sigla).map(t=>[String(t.sigla),{ok:t.ok===true,erro:t.erro?String(t.erro).slice(0,120):null}])):null;
      c.fontes[f.id]={...antes,tribunais,estado_tribunais:estado,ultima_tentativa:em,ultima_ok:em,desde:antes.desde||em,falhando_desde:null,erro:null,incompleta:r.completa!==true,
        ...(antes.falha_avisada_em?{voltou:true}:{})};
      // Conferida há mais de dois meses sai do registro; a que ninguém conferiu fica sempre.
      for(const [k,x] of Object.entries(c.itens))if(x.conferida&&agora.getTime()-Date.parse(x.conferida.em)>GUARDA_CONFERIDA*864e5)delete c.itens[k];
      return c;
    });
    return{ok:true,novas};
  }

  // ---- Ver ----
  async function montar(agora=now()){
    const e=await ler(),por=await fichas(),lista=Object.values(e.itens);let doDiario=[],erroDiario=null;
    try{doDiario=await diario()||[]}catch(x){erroDiario=String(x?.message||x).slice(0,160)}
    const j=juntar(doDiario,lista.map(x=>({...x,id:x.id,fonte:x.fonte}))),par=new Map(j.itens.filter(i=>i.de_fora&&i.djen_id!=null).map(i=>[i.de_fora.chave,i]));
    const itens=lista.map(x=>{
      const ficha=x.cnj?por.get(x.cnj):null,d=par.get(x.chave)||null,v={...x,processo_id:ficha?String(ficha.id):null,processo:ficha?String(ficha.nome||ficha.cliente||'Processo'):null,cnj_formatado:mascara(x.cnj),fonte_nome:daFonte(x.fonte)?.nome||x.fonte,
        no_diario:d?String(d.djen_id):null,data_do_diario:d?.data_do_diario||null};
      return{...v,...situacao(v,agora)};
    }).sort((a,b)=>Number(b.urgente)-Number(a.urgente)||(a.abre_sozinha_em||'0').localeCompare(b.abre_sozinha_em||'0'));
    return{e,itens,doDiario,erroDiario};
  }
  const pendentesDe=l=>l.filter(x=>!x.conferida);
  const publica=x=>{const {avisada_ao_titular,vezes_avisada,...r}=x;return{...r,avisada_ao_titular:avisada_ao_titular||null,vezes_avisada:vezes_avisada||0}};
  async function listar({perfil='admin'}={}){
    if(!VE.has(String(perfil)))throw erro('Perfil sem permissão para ver as intimações.',403);
    if(!ativo())return{ok:true,ligado:false,pendentes:[],conferidas:[],fontes:[]};
    const {e,itens,erroDiario}=await montar(),estados=[];
    for(const f of fontes){const s=await f.status?.().catch(()=>null)||{id:f.id,nome:f.nome,situacao:await f.ligada()?'ligada':'desligada'},x=e.fontes[f.id]||{};estados.push({...s,ultima_ok:x.ultima_ok||null,erro:x.erro?.mensagem||null,incompleta:x.incompleta===true,tribunais:Object.keys(x.tribunais||{}).sort(),diz_estado_por_tribunal:!!x.estado_tribunais})}
    const p=pendentesDe(itens);
    return{ok:true,ligado:true,fontes:estados,total:p.length,urgentes:p.filter(x=>x.urgente).length,so_no_portal:p.filter(x=>!x.no_diario).length,erro_diario:erroDiario,
      pendentes:p.map(publica),conferidas:itens.filter(x=>x.conferida).sort((a,b)=>b.conferida.em.localeCompare(a.conferida.em)).slice(0,50).map(publica)};
  }
  async function ver(chave){const x=(await montar()).itens.find(i=>i.chave===chave);if(!x)throw erro('Esta intimação não está mais na lista.',404);return publica(x)}
  async function texto(chave){
    const x=await ver(chave),f=daFonte(x.fonte);
    // Só a cópia que o serviço já tem. Não toca no tribunal.
    if(x.texto_cortado&&typeof f?.texto==='function')try{const t=semCpf(await f.texto(x.id));if(t)return{texto:t,inteiro:true}}catch{/* fica o trecho */}
    return{texto:x.texto||'',inteiro:!x.texto_cortado};
  }

  // ---- Registrar a conferência ----
  async function conferir({chave,acao,prazo,motivo='',perfil}={}){
    if(!PODE.has(String(perfil||'')))throw erro('Só o advogado ou o administrador registra a conferência.',403);
    if(!ACOES[acao])throw erro('Diga o resultado da conferência.');
    if(acao==='prazo'&&!diaOk(prazo))throw erro('Escreva o último dia do prazo.');
    const x=await ver(chave);if(x.conferida)throw erro('Já conferida em '+br(ymdSP(new Date(x.conferida.em)))+'.',409);
    let anotado=false,aviso=null;
    if(acao==='prazo'&&x.processo_id&&processStore?.mutate){
      const anotar=anotarPrazo||require('./prazo-conversa').anotar;
      try{await processStore.mutate(ps=>{const i=ps.findIndex(p=>String(p.id)===x.processo_id);if(i<0)throw new Error('ficha');ps[i]=anotar(ps[i],{data:prazo,motivo:'intimação no portal do '+(x.tribunal||'tribunal')+(x.avisada_em?', de '+br(x.avisada_em):''),por:String(perfil),now:now()});return ps[i]},String(perfil));anotado=true}
      catch(e){log('[Portal] prazo na ficha: '+(e?.message||e));throw erro('Não consegui gravar o prazo na ficha. A intimação continua esperando você.',503)}
    }else if(acao==='prazo')aviso='Este processo não tem ficha no LEX. O prazo ficou só nesta lista: cadastre o processo para ele entrar em Prazos.';
    const reg={acao,descricao:ACOES[acao],prazo:acao==='prazo'?prazo:null,motivo:String(motivo||'').slice(0,300),por:String(perfil),em:now().toISOString(),na_ficha:anotado};
    await mudar(c=>{if(c.itens[chave])c.itens[chave]={...c.itens[chave],conferida:reg};return c});
    return{ok:true,conferida:reg,aviso};
  }
  async function reabrir({chave,perfil}={}){
    if(!PODE.has(String(perfil||'')))throw erro('Só o advogado ou o administrador reabre.',403);
    let achou=false,ficha=false;await mudar(c=>{const x=c.itens[chave];achou=!!x?.conferida;if(achou){ficha=x.conferida.na_ficha===true;c.itens[chave]={...x,conferida:null,avisada_ao_titular:null}}return c});
    if(!achou)throw erro('Esta intimação não está conferida.',409);
    return{ok:true,aviso:ficha?'O prazo anotado na ficha continua lá. Se estiver errado, corrija em Prazos.':null};
  }

  // ---- Avisar e insistir ----
  function devidas(itens,agora){
    const h=horaSP(agora),t=agora.getTime(),dia=h>=7&&h<22,lembra=h>=8&&h<20,out={novas:[],lembretes:[]};
    if(!dia)return out;
    for(const x of pendentesDe(itens)){
      if(!x.avisada_ao_titular)out.novas.push(x);
      else if(lembra&&t-Date.parse(x.avisada_ao_titular)>=(x.urgente?INSISTE_URGENTE:INSISTE_COMUM))out.lembretes.push(x);
    }
    return out;
  }
  function mensagem({novas,lembretes}){
    const n=novas.length,m=lembretes.length,todas=[...novas,...lembretes],partes=[];
    partes.push(n?'PORTAL DOS TRIBUNAIS: '+n+(n===1?' intimação nova':' intimações novas')+(m?' e '+m+' que ainda '+(m===1?'espera':'esperam')+' conferência':'')+'.':'PORTAL DOS TRIBUNAIS: '+m+(m===1?' intimação ainda espera':' intimações ainda esperam')+' a sua conferência.');
    partes.push(todas.slice(0,8).map(linha).join('\n'));
    if(todas.length>8)partes.push('E mais '+(todas.length-8)+'. A lista inteira está em Publicações.');
    partes.push(RODAPE);
    return partes.join('\n\n');
  }
  async function insistir(agora=now()){
    const {itens}=await montar(agora),d=devidas(itens,agora),todas=[...d.novas,...d.lembretes];if(!todas.length)return{enviadas:0};
    const chaves=todas.map(x=>x.chave);let foi=false;
    try{foi=(await avisar(mensagem(d),{chaves,novas:d.novas.map(x=>x.chave)}))===true}catch(e){log('[Portal] aviso: '+(e?.message||e))}
    if(!foi){log('[Portal] entrega não confirmada; tento de novo na próxima rodada.');return{enviadas:0,devidas:todas.length}}
    await mudar(c=>{for(const k of chaves)if(c.itens[k]&&!c.itens[k].conferida)c.itens[k]={...c.itens[k],avisada_ao_titular:agora.toISOString(),vezes_avisada:(c.itens[k].vezes_avisada||0)+1};return c});
    return{enviadas:todas.length};
  }

  // ---- A leitura parou? ----
  // Três sinais: o serviço não responde; o serviço diz que um tribunal falhou; ou, quando ele não diz, um tribunal
  // que sempre trazia intimação ficou uma semana calado enquanto o Diário trouxe três ou mais dele (só suspeita).
  function problemas(e,doDiario,agora){
    const out=[],t=agora.getTime(),semana=mais(ymdSP(agora),-7);
    for(const f of fontes){
      const x=e.fontes[f.id];if(!x)continue;
      if(x.erro){
        const parou=['autorizacao','sem_api'].includes(x.erro.code);
        if(parou||t-Date.parse(x.falhando_desde)>=FALHA_AVISA)out.push({chave:f.id,texto:f.nome+': '+x.erro.mensagem+' A última leitura boa foi '+(x.ultima_ok?'em '+quandoBr(x.ultima_ok):'nenhuma')+'. Enquanto isso, intimação nova do portal NÃO chega ao LEX: confira nos tribunais.'});
        continue;
      }
      if(x.incompleta)out.push({chave:f.id+':incompleta',texto:f.nome+': a lista veio incompleta. Pode faltar intimação: confira nos tribunais.'});
      if(x.estado_tribunais){for(const [s,y] of Object.entries(x.estado_tribunais))if(!y.ok)out.push({chave:f.id+':'+s,texto:s+': o '+f.nome+' não está conseguindo ler este tribunal'+(y.erro?' ('+y.erro+')':'')+'. Confira no portal.'})}
      else for(const [s,y] of Object.entries(x.tribunais||{})){
        const calado=y.ultimo_item&&t-Date.parse(y.ultimo_item)>=7*864e5,noDiario=doDiario.filter(d=>(tribunalDoCnj(d?.cnj)||d?.tribunal)===s&&String(d?.disponibilizada_em||'').slice(0,10)>=semana).length;
        if(calado&&noDiario>=3)out.push({chave:f.id+':'+s,texto:s+': faz uma semana que o '+f.nome+' não traz nada, e o Diário trouxe '+noDiario+' no período. Pode ter parado: confira no portal e no '+f.nome+'.'});
      }
    }
    return out;
  }
  const quandoBr=iso=>{const d=new Date(iso);return br(ymdSP(d))+' às '+new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'}).format(d)};
  async function vigiar(agora=now()){
    const {e,doDiario}=await montar(agora),avisos=e.saude||{},achados=problemas(e,doDiario,agora),h=horaSP(agora);if(h<7||h>=22)return{problemas:achados.length};
    const devidos=achados.filter(p=>!(agora.getTime()-Date.parse(avisos[p.chave]||0)<REPETE_FALHA)),voltaram=fontes.filter(f=>e.fontes[f.id]?.voltou);
    const txt=[...(devidos.length?['LEITURA DO PORTAL COM PROBLEMA',...devidos.map(p=>'- '+p.texto)]:[]),...voltaram.map(f=>f.nome+': a leitura do portal voltou.')];
    let foi=false;if(txt.length)try{foi=(await avisar(txt.join('\n'),{chaves:[],novas:[]}))===true}catch{foi=false}
    await mudar(c=>{
      const vivos=new Set(achados.map(p=>p.chave)),s=Object.fromEntries(Object.entries(c.saude||{}).filter(([k])=>vivos.has(k)));
      if(foi){for(const p of devidos){s[p.chave]=agora.toISOString();if(c.fontes[p.chave])c.fontes[p.chave]={...c.fontes[p.chave],falha_avisada_em:agora.toISOString()}}for(const f of voltaram)c.fontes[f.id]={...c.fontes[f.id],voltou:false,falha_avisada_em:null}}
      c.saude=s;return c;
    });
    return{problemas:achados.length,avisados:foi?devidos.length:0};
  }

  async function rodar({forcar=false}={}){
    if(!ativo())return{skipped:'desligado'};if(rodando)return{skipped:'em_execucao'};rodando=true;
    try{
      const agora=now(),feito=[],e=await ler();
      for(const f of fontes){
        // Parada por falta de autorização: não lê, mas continua avisando que está parada.
        if(!await f.ligada())continue;
        const x=e.fontes[f.id];if(!forcar&&x?.ultima_ok&&agora.getTime()-Date.parse(x.ultima_ok)<INTERVALO-5*60e3)continue;
        feito.push({fonte:f.id,...await coletarDe(f,agora)});
      }
      return{ok:feito.every(x=>x.ok),feito,aviso:await insistir(agora),saude:await vigiar(agora)};
    }catch(x){log('[Portal] rodada: '+(x?.message||x));return{ok:false}}
    finally{rodando=false}
  }
  // Quem parou ou apagou a ligação de propósito não quer aviso de que ela parou.
  const esquecerFalha=id=>mudar(c=>{if(c.fontes[id])c.fontes[id]={...c.fontes[id],erro:null,falhando_desde:null,falha_avisada_em:null,voltou:false};return c});
  function start(){if(relogio||!ativo())return;primeiro=setTimeout(()=>rodar(),4*60*1000);relogio=setInterval(()=>rodar(),30*60*1000);primeiro.unref?.();relogio.unref?.()}
  function stop(){clearTimeout(primeiro);clearInterval(relogio);relogio=primeiro=null}
  return{ativo,rodar,listar,ver,texto,conferir,reabrir,insistir,vigiar,esquecerFalha,fonte:daFonte,start,stop};
}
let emUso=null;
const configurar=o=>(emUso=createIntimacoesPortal(o)),atual=()=>emUso;
module.exports={KEY,ACOES,createIntimacoesPortal,situacao,configurar,atual};
