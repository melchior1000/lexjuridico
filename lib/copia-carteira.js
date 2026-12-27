'use strict';
// =====================================================================
// CÓPIA DE SEGURANÇA DOS PROCESSOS
// ---------------------------------------------------------------------
// O cadastro inteiro do escritório é um registro só no banco, e o plano do banco não faz cópia. Uma gravação
// errada apagava tudo, sem volta. Aqui:
//  - todo dia o LEX guarda uma cópia inteira e lê de volta para conferir se ela está igual;
//  - ficam as dos últimos 14 dias e a primeira de cada mês, por um ano;
//  - ficha excluída fica guardada por 180 dias; sem conseguir guardar, a exclusão não acontece;
//  - voltar a uma cópia é ato do administrador, e antes disso o LEX guarda como estava;
//  - se a cópia do dia falhar, avisa.
// Limite conhecido: as cópias moram no mesmo banco. Protegem de erro e de exclusão, não da perda do banco inteiro.
// =====================================================================
const crypto=require('node:crypto');
const {rowsFromResult,requireSuccess}=require('./supabase');
const DIA='lex_copia_diaria_',ANTES='lex_copia_antes_',FORA='lex_fichas_excluidas_',MUDA='lex_ficha_antes_',DIAS=14,MESES=12,DIAS_FORA=180;
const JUNTO=['lex_contatos','lex_djen_tratamento','lex_agenda_compromissos','lex_office'];
const ymd=d=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(d);
const horaSP=d=>Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(d));
const sha=t=>crypto.createHash('sha256').update(t,'utf8').digest('hex');
const erro=(m,status=400)=>Object.assign(new Error(m),{status});

function createCopiaCarteira({records,processStore,notify=null,log=()=>{},now=()=>new Date(),intervalMs=60*60*1000}={}){
  if(!records?.request||!processStore?.read)throw new Error('Cópia de segurança sem dependências.');
  const banco=(...a)=>records.request(...a),tabela=records.table||'configuracoes';
  let rodando=null,timer=null,primeiro=null;const estado={ultima:null,erro:null,falhou_em:null};
  async function guardar(chave,valor){
    const em=now().toISOString();
    requireSuccess(await banco('POST',tabela,{chave,valor,atualizado_em:em},{on_conflict:'chave'},{Prefer:'resolution=merge-duplicates,return=minimal'}),'Guardar cópia');
  }
  async function fazer(chave,motivo){
    const st=await processStore.read();
    // Cadastro vazio nunca vira cópia: seria trocar a boa por nada.
    if(!st.processes.length)throw erro('O cadastro veio vazio; a cópia não foi feita.',409);
    const dados=JSON.stringify(st.processes),registros={};
    for(const k of JUNTO){const r=await records.read(k);if(r)registros[k]=r.value}
    await guardar(chave,{criado_em:now().toISOString(),motivo,versao:st.version,total:st.processes.length,sha:sha(dados),dados,registros});
    const lida=(await records.read(chave))?.value;
    if(!lida||typeof lida.dados!=='string'||sha(lida.dados)!==sha(dados))throw erro('A cópia foi gravada, mas não voltou igual.',503);
    return{chave,total:st.processes.length,criado_em:lida.criado_em};
  }
  async function listar(prefixos=[DIA,ANTES]){
    const out=[];
    for(const p of prefixos)out.push(...rowsFromResult(await banco('GET',tabela,null,{select:'chave,criado_em:valor->>criado_em,total:valor->>total,motivo:valor->>motivo',chave:'like.'+p+'*',order:'chave.desc',limit:'200'}),'Listar cópias'));
    return out.map(r=>({chave:r.chave,criado_em:r.criado_em,total:Number(r.total)||0,motivo:r.motivo||null})).sort((a,b)=>String(b.criado_em).localeCompare(String(a.criado_em)));
  }
  // Só apaga cópia velha, e só depois que a nova foi conferida.
  async function limpar(){
    const dias=await listar([DIA]),hoje=ymd(now()),primeiras=new Map();
    for(const c of dias.slice().reverse()){const d=c.chave.slice(DIA.length),m=d.slice(0,7);if(!primeiras.has(m))primeiras.set(m,c.chave)}
    const meses=new Set([...primeiras].sort().slice(-MESES).map(([,k])=>k)),corte=ymd(new Date(now().getTime()-DIAS*864e5));
    const sair=dias.filter(c=>/^\d{4}-\d{2}-\d{2}$/.test(c.chave.slice(DIA.length))&&c.chave.slice(DIA.length)<corte&&c.chave.slice(DIA.length)<hoje&&!meses.has(c.chave)).map(c=>c.chave);
    const velhas=async(p,n)=>(await listar([p])).filter(c=>Date.parse(c.criado_em)<now().getTime()-n*864e5).map(c=>c.chave);
    for(const k of [...sair,...await velhas(ANTES,60),...await velhas(FORA,DIAS_FORA),...await velhas(MUDA,60)])requireSuccess(await banco('DELETE',tabela,null,{chave:'eq.'+k}),'Tirar cópia velha');
    return sair.length;
  }
  async function tick(){
    if(rodando)return rodando;
    return rodando=(async()=>{
      const hoje=ymd(now()),chave=DIA+hoje;
      try{
        const tem=(await listar([DIA])).find(c=>c.chave===chave);
        if(tem){estado.ultima=tem;estado.erro=null;return{skipped:'ja_feita'}}
        const r=await fazer(chave,'cópia do dia');estado.ultima=r;estado.erro=null;estado.falhou_em=null;
        await limpar().catch(e=>log('[Cópia] limpeza: '+e.message));
        log('[Cópia] cadastro guardado e conferido: '+r.total+' processos.');return{ok:true,...r};
      }catch(e){
        log('[Cópia] falhou: '+e.message);estado.erro=e.message;
        // Avisa uma vez por dia, em hora de gente, quando a cópia do dia não sai.
        const h=horaSP(now());
        if(h>=8&&h<=20&&estado.falhou_em!==hoje&&typeof notify==='function'&&(await Promise.resolve(notify('Atenção: não consegui fazer a cópia de segurança dos processos hoje ('+e.message+'). Tento de novo a cada hora.')).catch(()=>false))===true)estado.falhou_em=hoje;
        return{ok:false,erro:e.message};
      }finally{rodando=null}
    })();
  }
  // Chamado antes de gravar um cadastro com fichas a menos.
  async function antesDeExcluir(fichas,quem){
    if(!fichas.length)return;
    await guardar(FORA+now().toISOString().replace(/[^0-9]/g,'')+'_'+crypto.randomBytes(3).toString('hex'),{criado_em:now().toISOString(),motivo:'exclusão',total:fichas.length,por:String(quem||'lex').slice(0,60),fichas});
  }
  // Ficha como estava antes de um laudo ou análise mexer nela. Antes ficava só na memória do servidor.
  async function antesDeMudar(ficha,motivo){
    if(!ficha)return false;
    const id=String(ficha.id).replace(/[^A-Za-z0-9_-]/g,'').slice(0,40);
    try{await guardar(MUDA+id+'_'+now().toISOString().replace(/[^0-9]/g,''),{criado_em:now().toISOString(),motivo:String(motivo||'').slice(0,60),total:1,ficha});return true}
    catch(e){log('[Cópia] ficha antes de mudar: '+e.message);return false}
  }
  async function voltar({chave,perfil}={}){
    if(perfil!=='admin')throw erro('Só o administrador volta a uma cópia.',403);
    if(!new RegExp('^('+DIA+'|'+ANTES+')[0-9TZ_-]+$').test(String(chave||'')))throw erro('Escolha uma cópia da lista.');
    const c=(await records.read(chave))?.value;
    if(!c||typeof c.dados!=='string')throw erro('Essa cópia não existe mais.',404);
    if(sha(c.dados)!==c.sha)throw erro('Essa cópia não confere com a marca dela. Nada foi trocado.',409);
    const ps=JSON.parse(c.dados);if(!Array.isArray(ps)||!ps.length)throw erro('Essa cópia está vazia. Nada foi trocado.',409);
    const atual=await processStore.read();let antes=null;
    if(atual.processes.length)antes=await fazer(ANTES+now().toISOString().replace(/[^0-9]/g,''),'como estava antes de voltar à cópia');
    const r=await processStore.mutate(lista=>{lista.splice(0,lista.length,...ps);return ps.length},'copia-de-seguranca');
    return{ok:true,total:ps.length,versao:r.version,antes:antes?.chave||null};
  }
  function start(){if(timer)return;primeiro=setTimeout(tick,2*60*1000);timer=setInterval(tick,intervalMs);primeiro.unref?.();timer.unref?.()}
  function stop(){clearTimeout(primeiro);clearInterval(timer);primeiro=timer=null}
  return{tick,listar,voltar,antesDeExcluir,antesDeMudar,limpar,estado,start,stop};
}
module.exports={createCopiaCarteira,DIA,ANTES,FORA,MUDA};
