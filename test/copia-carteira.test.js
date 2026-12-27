'use strict';
// 27/12/2026: uma gravação com a lista vazia apagava o cadastro inteiro com resposta "ok", e não havia cópia. Dados inventados.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {ProcessStore}=require('../lib/process-store'),{RecordStore}=require('../lib/record-store'),{createCopiaCarteira,DIA,ANTES,FORA}=require('../lib/copia-carteira');
const val=(r,c)=>{const p=c.split('->>');return p[1]?r[p[0]]?.[p[1]]:r[p[0]]};
function banco(){
  const t={configuracoes:[],processos_cache:[]},b={t,cair:null,req:async(m,tab,corpo,q={},h={})=>{
    if(b.cair?.(m,tab,corpo))return{ok:false,status:503,body:{error:'fora'}};
    const filtros=Object.entries(q).filter(([k])=>!['select','order','limit','offset','on_conflict'].includes(k));
    const bate=r=>filtros.every(([k,v])=>v.startsWith('eq.')?String(r[k])===v.slice(3):v.startsWith('like.')?String(r[k]).startsWith(v.slice(5,-1)):true);
    if(m==='POST'){const x=structuredClone(corpo),k=tab==='configuracoes'?'chave':'id',i=t[tab].findIndex(r=>r[k]===x[k]);if(i>=0)t[tab][i]=x;else t[tab].push(x);return{ok:true,status:201,body:/minimal/.test(h.Prefer||'')?null:[x]}}
    if(m==='PATCH'){const r=t[tab].filter(bate);r.forEach(x=>Object.assign(x,structuredClone(corpo)));return{ok:true,status:200,body:structuredClone(r)}}
    if(m==='DELETE'){t[tab]=t[tab].filter(r=>!bate(r));return{ok:true,status:204,body:null}}
    let r=t[tab].filter(bate).map(x=>{if(!q.select)return x;const y={};for(const e of q.select.split(',')){const [a,c]=e.includes(':')?e.split(':'):[e,e];y[a]=val(x,c)??null}return y});
    return{ok:true,status:200,body:structuredClone(r)};
  }};return b;
}
const fichas=n=>Array.from({length:n},(_,i)=>({id:'p'+i,nome:'Cliente Modelo '+i,status:'ATIVO'}));
async function cenario(n=30){
  const b=banco(),rel={t:new Date('2026-12-27T12:00:00Z')},records=new RecordStore(b.req);let copias;
  const processStore=new ProcessStore(b.req,{guardar:true,antesDeExcluir:(f,q)=>copias.antesDeExcluir(f,q)}),avisos=[];
  copias=createCopiaCarteira({records,processStore,notify:async t=>{avisos.push(t);return true},now:()=>rel.t});
  if(n)await processStore.mutate(ps=>{ps.push(...fichas(n))});
  return{b,rel,records,processStore,copias,avisos,chaves:p=>b.t.configuracoes.map(r=>r.chave).filter(k=>k.startsWith(p))};
}
test('aparelho com a lista vazia ou incompleta não apaga o cadastro: recebe a lista certa de volta',async()=>{
  const c=await cenario(),v=(await c.processStore.read()).version;
  for(const lista of [[],fichas(20)])await assert.rejects(c.processStore.replace(lista,v,'celular'),e=>e.status===409&&e.code==='lista_incompleta'&&e.state.processes.length===30);
  assert.equal((await c.processStore.read()).processes.length,30);
});
test('excluir uma ficha continua funcionando, e ela fica guardada antes; se não der para guardar, não exclui',async()=>{
  const c=await cenario(),st=await c.processStore.read();
  const r=await c.processStore.replace(st.processes.slice(1),st.version,'celular');assert.equal(r.processes.length,29);
  const k=c.chaves(FORA);assert.equal(k.length,1);assert.equal((await c.records.read(k[0])).value.fichas[0].nome,'Cliente Modelo 0');
  c.b.cair=(m,t)=>t==='configuracoes'&&m==='POST';const s2=await c.processStore.read();
  await assert.rejects(c.processStore.replace(s2.processes.slice(1),s2.version,'celular'),/Nada foi alterado/);
  c.b.cair=null;assert.equal((await c.processStore.read()).processes.length,29);
});
test('uma cópia por dia, conferida; velhas saem, menos a primeira de cada mês',async()=>{
  const c=await cenario();assert.equal((await c.copias.tick()).total,30);assert.equal((await c.copias.tick()).skipped,'ja_feita');
  const v=(await c.records.read(DIA+'2026-12-27')).value;assert.equal(v.total,30);assert.equal(JSON.parse(v.dados).length,30);
  for(let i=0;i<40;i++){c.rel.t=new Date(c.rel.t.getTime()+864e5);await c.copias.tick()}
  const k=c.chaves(DIA).sort();assert.ok(k.includes(DIA+'2026-12-27'));assert.ok(k.includes(DIA+'2027-01-01'));assert.ok(k.includes(DIA+'2027-02-05'));assert.ok(!k.includes(DIA+'2027-01-10'));assert.ok(k.length<=18,String(k.length));
});
test('cópia que não volta igual é falha e avisa uma vez; cadastro vazio nunca vira cópia',async()=>{
  const c=await cenario();c.b.cair=(m,t,corpo)=>m==='POST'&&t==='configuracoes';
  assert.equal((await c.copias.tick()).ok,false);await c.copias.tick();assert.equal(c.avisos.length,1);assert.match(c.avisos[0],/não consegui fazer a cópia/);
  c.b.cair=null;assert.equal((await c.copias.tick()).ok,true);assert.equal(c.copias.estado.erro,null);
  const v=await cenario(0);assert.equal((await v.copias.tick()).ok,false);assert.equal(v.chaves(DIA).length,0);
});
test('ficha antes de um laudo mexer nela fica no banco, não só na memória',async()=>{
  const c=await cenario(3),{MUDA}=require('../lib/copia-carteira');assert.equal(await c.copias.antesDeMudar({id:'p1',nome:'Cliente Modelo'},'pericia_anexar'),true);
  const k=c.chaves(MUDA);assert.equal(k.length,1);assert.equal((await c.records.read(k[0])).value.ficha.nome,'Cliente Modelo');
});
test('voltar: só o administrador, com a cópia inteira, e guardando antes como estava',async()=>{
  const c=await cenario();await c.copias.tick();
  await c.processStore.mutate(ps=>{ps.splice(0,ps.length,{id:'z',nome:'Errado'})});assert.equal((await c.processStore.read()).processes.length,1);
  await assert.rejects(c.copias.voltar({chave:DIA+'2026-12-27',perfil:'advogado'}),/administrador/);
  await assert.rejects(c.copias.voltar({chave:'pje',perfil:'admin'}),/lista/);
  const r=await c.copias.voltar({chave:DIA+'2026-12-27',perfil:'admin'});assert.equal(r.total,30);
  assert.equal((await c.processStore.read()).processes.length,30);assert.equal(c.chaves(ANTES).length,1);
  c.b.t.configuracoes.find(x=>x.chave===DIA+'2026-12-27').valor.dados='[]';
  await assert.rejects(c.copias.voltar({chave:DIA+'2026-12-27',perfil:'admin'}),/não confere/);
});
test('aparelho sem espaço não avança a versão (antes mandava a lista velha por cima do servidor)',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8'),i=html.indexOf('let _avisouSemEspaco'),j=html.indexOf('// Flag para evitar concorrência de sync');
  const ditos=[],ctx={SK:'sk',CK:'ck',toast:t=>ditos.push(t),localStorage:{setItem(){throw new Error('QuotaExceeded')},removeItem(){}}};
  vm.runInNewContext(html.slice(i,j)+';globalThis.r=_guardarListaDoServidor([1]);',ctx);assert.equal(ctx.r,false);assert.match(ditos[0],/sem espaço/);
  for(const t of ['_guardarListaDoServidor(data.processos)) return;','_guardarListaDoServidor(d2.processos)) return false;'])assert.ok(html.includes(t),t);
  assert.doesNotMatch(html,/setItem\(SK, JSON\.stringify\((data|d2)\.processos\)\); \} catch\(e\)\{ console\.warn/);
});
test('servidor: cópia ligada, exclusão guardada e rota só do administrador',()=>{
  const bot=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8'),rotas=fs.readFileSync(path.join(__dirname,'..','lib','office-routes.js'),'utf8');
  assert.match(bot,/antesDeExcluir:\(f,q\)=>copiaCarteira\.antesDeExcluir\(f,q\)/);assert.match(bot,/if\(!LEX_ENSAIO\)\{acessoTribunal\.start\(\);copiaCarteira\.start\(\)\}/);
  assert.match(rotas,/\/api\/escritorio\/copias'\) \{\s*if\(profile!=='admin'\)/);
});
