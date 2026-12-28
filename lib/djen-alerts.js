'use strict';
// Aviso imediato de intimação/publicação nova do Diário (DJEN) ao titular.
//
// A leitura do DJEN (djen-monitor.syncDjen) grava e casa as publicações, mas regrava
// as mesmas linhas a cada rodada — não serve para saber o que é "novo". Aqui guardamos,
// num registro próprio, os djen_id já avisados POR CANAL. Regras:
// - só avisa publicação já classificada (casada com processo ou órfã);
// - cada canal (WhatsApp, Telegram) tem o seu controle: só marca como avisada naquele
//   canal DEPOIS que ele confirmar a entrega; canal que falhou tenta de novo na próxima
//   rodada, sem repetir no canal que já recebeu;
// - lê a janela inteira em páginas (não para nas primeiras 500);
// - na primeira vez não despeja o acervo: manda um aviso de "ligado" e marca o que já existe;
// - banco fora: falha fechada, não envia nem marca nada;
// - prazo nunca nasce aqui: a mensagem lembra que a sugestão só vale com a confirmação;
// - intimação gravada e não ligada ao processo ("nova" parada há 15 min) também é avisada;
// - intimação CANCELADA no Diário depois de avisada (ou com prazo já confirmado) gera um aviso
//   único: o titular pode ter contado prazo dela.
const {rowsFromResult}=require('./supabase');
const {divergenciaPublicacao,alertasDePrazo,textoDoAlerta,cleanText,semTexto}=require('./deadline-suggestion');
const {comProposta,atrasoDe}=require('./djen-tratamento');
const {PORTAL}=require('./regra-prazo');

const KEY='lex_djen_avisados';
const MAX_ITENS=8;
// "nova" é a comunicação gravada e ainda não ligada a processo. Logo depois da leitura é normal
// (está sendo classificada); parada há 15 minutos, é falha de ligação e o titular precisa saber.
const NOVA_PARADA_MS=15*60*1000;
const PAGINA=500,MAX_PAGINAS=20;
// Canal que recusou várias vezes seguidas (WhatsApp desligado) só é tentado de novo a cada 6 horas. Quando
// volta, não despeja o que já saiu por outro canal há mais de dois dias.
const FALHAS_SEGUIDAS=3,DESCANSO_MS=6*60*60*1000,VOLTA_MS=48*60*60*1000;

function ymd(date){return new Date(date.getTime()-3*3600*1000).toISOString().slice(0,10)}
function brDate(s){const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(s||''));return m?m[3]+'/'+m[2]:'—'}
function cnjMask(d){
  const x=String(d||'').replace(/\D/g,'');
  return x.length===20?x.slice(0,7)+'-'+x.slice(7,9)+'.'+x.slice(9,13)+'.'+x.slice(13,14)+'.'+x.slice(14,16)+'.'+x.slice(16):(x||'sem número');
}

// Hora, ordem imediata ou data marcada: vai no próprio aviso, lido do texto na hora, sem esperar a
// proposta de prazo ficar pronta. A mensagem mostra poucos itens, então estes vão na frente.
const SEM_TEXTO=[{alerta:'sem_texto'}];
const NO_AVISO=new Set(['prazo_em_horas','cumprir_ja','prazo_com_data','ato_com_data','prazo_em_meses']);
const avisosDe=r=>{
  if(semTexto(r))return SEM_TEXTO;
  const d=String(r?.data_disponibilizacao||'').slice(0,10);
  try{return alertasDePrazo(cleanText(r?.texto),{desde:/^\d{4}-\d{2}-\d{2}$/.test(d)?d:null,temDias:true}).filter(a=>NO_AVISO.has(a.alerta))}
  catch{return[]}
};
// Prazo lido do texto, contado pelo Diário: vai no próprio aviso, no dia em que a publicação sai.
const br=ymd=>/^\d{4}-\d{2}-\d{2}$/.test(String(ymd||''))?ymd.slice(8,10)+'/'+ymd.slice(5,7)+'/'+ymd.slice(0,4):null;
const segura=s=>[s?.due_at_seguro,s?.due_at_proposto].filter(br).sort()[0]||null;
function prazoDe(r){
  if(divergenciaPublicacao(r))return'A data da publicação informada pelo Diário não bate com a calculada: confira a certidão antes de contar o prazo.';
  const s=r?.prazo_sugestao;if(!s||typeof s!=='object')return null;
  const data=segura(s);
  if(data)return'Prazo estimado: '+s.dias+(s.dias===1?' dia útil':' dias úteis')+', até '+br(data)+'. Confira se é da sua parte.';
  const dias=[...new Set((Array.isArray(s.candidates)?s.candidates:[]).map(c=>Number(c?.dias)).filter(n=>n>0))].sort((a,b)=>a-b).slice(0,6);
  return dias.length&&s.status!=='depende_de_outro_ato'?'Fala em prazo de '+dias.join(', ')+' dias: leia e informe a data.':null;
}
const ondeDe=(r,nomes)=>{const nome=r.status==='casada'&&r.processo_id?nomes.get(String(r.processo_id)):null;return{nome,texto:nome?nome+' ('+cnjMask(r.cnj)+')':cnjMask(r.cnj)}};
const RODAPE='Diga "intimações a tratar" (ou abra Publicações) para ver o texto e o prazo proposto, que só vale depois da sua confirmação (CONFIRMO PRAZO nº dd/mm/aaaa). '+PORTAL;
// Cada parte é uma mensagem com as publicações que ela mostra: só estas são dadas como avisadas. As mais
// urgentes vão na primeira, por inteiro; as outras vêm em seguida, uma por linha. Antes só saíam 8 e o
// resto virava "e mais 95", já marcado como avisado. O que não couber fica para a rodada
// seguinte, sem ser dado como avisado; só acima de RESTO_MAX (carga enorme) vale o resumo, para não virar enxurrada.
const TAMANHO=3400,MAX_PARTES=6,RESTO_MAX=600;
function partes(lista,nomes){
  const peso=x=>x.avisos.some(a=>a.alerta==='prazo_em_horas'||a.alerta==='cumprir_ja'||a.alerta==='sem_texto')?0:x.avisos.length?1:2;
  const xs=lista.map(r=>({r,avisos:avisosDe(r),data:(!divergenciaPublicacao(r)&&segura(r.prazo_sugestao))||'9999'})).sort((a,b)=>peso(a)-peso(b)||a.data.localeCompare(b.data)),n=xs.length;
  const lines=['📰 '+n+(n===1?' intimação/publicação nova':' intimações/publicações novas')+' no Diário (DJEN):'];
  for(const {r,avisos} of xs.slice(0,MAX_ITENS)){
    const {nome,texto}=ondeDe(r,nomes),onde=nome?texto:r.status==='nova'?texto+', o LEX leu, mas não conseguiu ligar ao processo: confira':texto+' — não está cadastrado no LEX';
    const oab=String(r.numero_oab||'')==='NUMERO'?', achada pelo número do processo; a sua OAB não aparece nela':String(r.numero_oab||'')==='NOME'?', achada pelo NOME do advogado, '+(r.payload?.lex_inscricao?.oab?'com a OAB '+r.payload.lex_inscricao.oab+'/'+r.payload.lex_inscricao.uf:'sem a sua OAB')+': confira se é sua':r.numero_oab?' · OAB '+r.numero_oab+'/'+String(r.uf_oab||'').toUpperCase():'';
    const num=/^[A-Za-z0-9_-]{1,40}$/.test(String(r.djen_id||''))?'nº '+r.djen_id+' · ':'';
    lines.push('• '+num+brDate(r.data_disponibilizacao)+' · '+(r.tribunal||'tribunal?')+' · '+(r.tipo||'Comunicação')+' — '+onde+oab);
    const atraso=atrasoDe(r);if(atraso>1)lines.push('  ATRASO: saiu no Diário há '+atraso+' dias e só agora chegou ao LEX. O prazo pode já estar correndo.');
    for(const a of avisos)lines.push('  ATENÇÃO: '+textoDoAlerta(a));
    const p=prazoDe(r);if(p)lines.push('  '+p);
  }
  const id=x=>String(x.r.djen_id),out=[];
  if(n>MAX_ITENS)lines.push('As outras '+(n-MAX_ITENS)+' vêm na sequência.');
  lines.push(RODAPE);out.push({texto:lines.join('\n'),ids:xs.slice(0,MAX_ITENS).map(id)});
  let atual=null;
  for(let i=MAX_ITENS;i<n;i++){
    const {r,data}=xs[i],{nome,texto}=ondeDe(r,nomes);
    const linha='• '+brDate(r.data_disponibilizacao)+' · '+(r.tribunal||'tribunal?')+' · '+(nome?nome.slice(0,70)+' ('+cnjMask(r.cnj)+')':texto+' (não cadastrado)')+(data!=='9999'?' · até '+br(data):'');
    if(!atual||atual.texto.length+linha.length+1>TAMANHO){
      if(out.length>=MAX_PARTES){const ult=out[out.length-1],muitas=n-i>RESTO_MAX;ult.texto+='\nE mais '+(n-i)+(muitas?'':', que mando no próximo aviso')+'. A lista inteira está em Publicações.';if(muitas)ult.ids.push(...xs.slice(i).map(id));break}
      atual={texto:'Continuação das '+n+' publicações novas:',ids:[]};out.push(atual);
    }
    atual.texto+='\n'+linha;atual.ids.push(id(xs[i]));
  }
  return out;
}
const compose=(lista,nomes)=>partes(lista,nomes).map(p=>p.texto).join('\n\n');
function composeCanceladas(canceladas,nomes){
  const lines=['Atenção: '+(canceladas.length===1?'Intimação CANCELADA':'Intimações CANCELADAS')+' no Diário (DJEN) pelo tribunal:'];
  for(const r of canceladas.slice(0,MAX_ITENS)){
    const nome=r.processo_id?nomes.get(String(r.processo_id)):null;
    lines.push('• nº '+String(r.djen_id)+' · '+brDate(r.data_disponibilizacao)+' · '+(r.tribunal||'tribunal?')+' · '+(nome?nome+' ('+cnjMask(r.cnj)+')':cnjMask(r.cnj))
      +(r.motivo_cancelamento?' — '+String(r.motivo_cancelamento).replace(/\s+/g,' ').slice(0,160):'')
      +(r.prazo_cunhado===true?'\n  Atenção: Há prazo que você confirmou a partir dela no processo: confira e, se não vale mais, dê baixa.':''));
  }
  if(canceladas.length>MAX_ITENS)lines.push('… e mais '+(canceladas.length-MAX_ITENS)+'.');
  lines.push('Se o tribunal republicar, a nova publicação chega como intimação nova, com o prazo contado dela.');
  return lines.join('\n');
}

async function lerJanela(sbReq,desde){
  const out=[];
  for(let pagina=0;pagina<MAX_PAGINAS;pagina++){
    const rows=rowsFromResult(await sbReq('GET','djen_comunicacoes',null,{
      status:'in.(casada,orfa,nova,cancelada)',data_disponibilizacao:'gte.'+desde,order:'data_disponibilizacao.asc,djen_id.asc',
      limit:String(PAGINA),offset:String(pagina*PAGINA)
    }),'Listar publicações DJEN para aviso');
    out.push(...rows);
    if(rows.length<PAGINA)return out;
  }
  throw new Error('Janela do DJEN com mais de '+(PAGINA*MAX_PAGINAS)+' publicações; aviso suspenso para não perder nenhuma.');
}

// canais: {whatsapp: text=>Promise<bool>, telegram: ...} ou função que devolve esse mapa
// (avaliada a cada rodada; só entram canais configurados).
function createDjenAlerts({sbReq,records,processStore,canais,log=()=>{},now=()=>new Date(),janelaDias=10,individual=false}={}){
  if(typeof sbReq!=='function'||!records?.read||!records?.change||!canais)throw new Error('Aviso do DJEN sem dependências.');
  let running=false;const falhas=new Map();

  // Guarda os avisados que ainda estão na janela lida (+ os novos). Fora da janela a
  // publicação não volta a ser lida, então pode sair; dentro dela, nunca sai (sem repetir).
  async function marcar(canal,ids,current,naJanela,canceladasIds=[]){
    await records.change(KEY,cur=>{
      const base=cur||{ligado_em:current.toISOString(),canais:{}};
      const antes=base.canais?.[canal]?.ids||[];
      const todos=[...new Set([...antes.map(String).filter(id=>naJanela.has(id)),...ids])];
      const cancAntes=base.canais?.[canal]?.canceladas||[];
      const canceladas=[...new Set([...cancAntes.map(String).filter(id=>naJanela.has(id)),...canceladasIds.map(String)])];
      return{...base,canais:{...(base.canais||{}),[canal]:{ids:todos,canceladas,avisado_em:new Date().toISOString()}}};
    });
  }

  async function tick(){
    if(running)return{skipped:'em_execucao'};
    running=true;
    try{
      const mapa=Object.entries((typeof canais==='function'?canais():canais)||{}).filter(([,fn])=>typeof fn==='function');
      if(!mapa.length)return{skipped:'sem_canal'};
      const current=now();
      const rows=await lerJanela(sbReq,ymd(new Date(current.getTime()-janelaDias*86400000)));
      const naJanela=new Set(rows.filter(r=>r&&r.djen_id!=null).map(r=>String(r.djen_id)));
      const estado=(await records.read(KEY))?.value||{};
      // As que voltam à lista pelo resgate saem no aviso dele (lib/diario-antigo.js), não aqui também.
      const resgatadas=new Set(((await records.read('lex_resgate_publicacoes').catch(()=>null))?.value?.itens||[]).map(x=>String(x.id)));
      let nomes=null,ok=true,maxNovas=0,entregou=false;
      const porCanal={};
      // Avisável: classificada (casada/órfã) ou "nova" parada (não ligada ao processo há 15 min).
      const avisavel=r=>!resgatadas.has(String(r.djen_id))&&(r.status==='casada'||r.status==='orfa'||(r.status==='nova'&&!(current.getTime()-Date.parse(r.observado_em||'')<NOVA_PARADA_MS)));
      for(const [canal,enviar] of mapa){
        const reg=estado.canais?.[canal];
        const primeira=!reg;let jaEntregues=[];
        const vistos=new Set((reg?.ids||[]).map(String));
        const cancVistas=new Set((reg?.canceladas||[]).map(String));
        if(individual&&canal==='telegram'){
          try{
            const resgate=(await records.read('lex_resgate_publicacoes'))?.value;
            const resultado=await require('./fila-publicacoes').fila({records,sbReq,rows,resgate:resgate?.itens||[],enviar,relogio:now,agora:current,desde:ymd(new Date(current.getTime()-janelaDias*86400000))});
            const canceladas=rows.filter(r=>r?.status==='cancelada'&&!cancVistas.has(String(r.djen_id)));
            if(canceladas.length){
              for(let j=0;j<canceladas.length;j+=6){
                const lote=canceladas.slice(j,j+6);
                if(await enviar(composeCanceladas(lote,new Map()))!==true){resultado.ok=false;break}
                await marcar(canal,[],current,naJanela,lote.map(r=>String(r.djen_id)));
              }
            }
            porCanal[canal]=resultado;
            maxNovas=Math.max(maxNovas,resultado.novas);
            if(!resultado.ok)ok=false;
            if(resultado.entregues)entregou=true;
          }catch(e){ok=false;porCanal[canal]={ok:false};log('[DJEN] Falha na fila individual. Repetir na próxima rodada.')}
          continue;
        }
        const novas=rows.filter(r=>r&&r.djen_id!=null&&!vistos.has(String(r.djen_id))&&avisavel(r));
        // Cancelada depois de avisada (ou com prazo já confirmado a partir dela): aviso uma vez.
        const canceladas=primeira?[]:rows.filter(r=>r&&r.djen_id!=null&&r.status==='cancelada'&&!cancVistas.has(String(r.djen_id))&&(vistos.has(String(r.djen_id))||r.prazo_cunhado===true));
        maxNovas=Math.max(maxNovas,novas.length);
        if(!novas.length&&!canceladas.length){
          if(primeira)await marcar(canal,[],current,naJanela);
          porCanal[canal]={ok:true,novas:0,primeira};
          continue;
        }
        const f=falhas.get(canal);
        if(f?.n>=FALHAS_SEGUIDAS&&current.getTime()-f.em<DESCANSO_MS){ok=false;porCanal[canal]={ok:false,reason:'canal_parado',novas:novas.length};continue}
        // O segundo dado diz quais publicações o texto mostra: no Telegram elas ganham botões.
        const mandar=async(texto,quais)=>{
          let foi=false;try{foi=(await enviar(texto,quais))===true}catch{foi=false}
          if(foi)falhas.delete(canal);else falhas.set(canal,{n:(falhas.get(canal)?.n||0)+1,em:current.getTime()});
          return foi;
        };
        const parou=()=>{ok=false;log('[DJEN avisos] '+canal+' não confirmou a entrega; nova tentativa na próxima rodada.');porCanal[canal]={ok:false,reason:'entrega_nao_confirmada',novas:novas.length}};
        if(primeira){
          if(!await mandar('📰 Avisos do Diário (DJEN) ligados. Já estão no LEX '+novas.length+' publicação(ões) dos últimos '+janelaDias+' dias — diga "tem intimação nova?" para ver. De agora em diante aviso cada nova assim que o LEX ler o Diário.')){parou();continue}
          await marcar(canal,novas.map(r=>String(r.djen_id)),current,naJanela);
        }else{
          if(!nomes){
            nomes=new Map();
            try{const st=await processStore?.read?.();nomes=new Map((st?.processes||[]).map(p=>[String(p.id),p.nome||p.cliente||'Processo']))}
            catch{/* sem nome do processo: o número basta */}
          }
          let mandarEstas=novas;
          if(current.getTime()-Date.parse(reg.avisado_em||'')>VOLTA_MS){
            const corte=ymd(new Date(current.getTime()-VOLTA_MS)),emOutro=new Set(Object.entries(estado.canais||{}).filter(([c])=>c!==canal).flatMap(([,x])=>(x?.ids||[]).map(String)));
            const ja=novas.filter(r=>emOutro.has(String(r.djen_id))&&String(r.data_disponibilizacao||'')<corte);
            if(ja.length){mandarEstas=novas.filter(r=>!ja.includes(r));jaEntregues=ja.map(r=>String(r.djen_id));if(!mandarEstas.length&&!canceladas.length){porCanal[canal]={ok:true,novas:0,primeira};continue}}
          }
          const envios=mandarEstas.length?partes(await Promise.all(mandarEstas.map(comProposta)),nomes):[];
          if(canceladas.length)envios.push({texto:composeCanceladas(canceladas,nomes),ids:[],canceladas:canceladas.map(r=>String(r.djen_id))});
          let faltou=false;
          const novasIds=envios.flatMap(e=>e.ids),ultimaNova=envios.filter(e=>e.ids.length).at(-1);
          for(const e of envios){
            if(!await mandar(e.texto,e.ids.length?{ids:e.ids,todas:novasIds,ultima:e===ultimaNova}:undefined)){faltou=true;break}
            await marcar(canal,[...e.ids,...jaEntregues],current,naJanela,e.canceladas||[]);jaEntregues=[];
          }
          if(faltou){parou();continue}
        }
        entregou=true;
        porCanal[canal]={ok:true,novas:novas.length,canceladas:canceladas.length,primeira};
      }
      // Nenhum canal recebeu o que havia de novo: fica anotado para o aplicativo mostrar (lerLeitura).
      const algumOk=entregou||Object.values(porCanal).some(x=>x.ok);
      if(!algumOk||estado.sem_entrega)await records.change(KEY,cur=>{
        if(algumOk){if(!cur?.sem_entrega)return cur;const {sem_entrega,...resto}=cur;return resto}
        return{...(cur||{ligado_em:current.toISOString(),canais:{}}),sem_entrega:{desde:cur?.sem_entrega?.desde||current.toISOString(),novas:maxNovas}};
      });
      return ok?{ok:true,novas:maxNovas,por_canal:porCanal}:{ok:false,reason:'entrega_nao_confirmada',novas:maxNovas,por_canal:porCanal};
    }catch(error){
      log('[DJEN avisos] falhou: '+error.message);
      return{ok:false,error:error.message};
    }finally{running=false}
  }
  return{tick};
}
module.exports={createDjenAlerts,KEY,compose,partes,composeCanceladas,cnjMask};
