'use strict';
// Pedido do titular, 31/12/2026: Diário lido duas vezes por dia e um aviso por dia no Telegram, sem perder prazo.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const H=require('../lib/horarios-diario');
const {createAvisoDoDia,emMensagens,KEY}=require('../lib/aviso-do-dia');
const sp=(d,h,m=0)=>new Date(Date.parse(d+'T00:00:00-03:00')+(h*60+m)*60e3);
function recs(){const m=new Map();let fora=false;return{m,fora:x=>{fora=x},async read(k){if(fora)throw new Error('banco fora');return m.has(k)?{value:structuredClone(m.get(k))}:null},async change(k,f){if(fora)throw new Error('banco fora');const n=f(m.has(k)?structuredClone(m.get(k)):null);if(n!==undefined)m.set(k,structuredClone(n));return{value:n}}}}
function aviso(over={}){
  const r=recs(),st={t:sp('2027-01-04',9)},msgs=[];let ok=true;
  const a=createAvisoDoDia({records:r,now:()=>st.t,enviar:async(t,q)=>{const foi=typeof ok==='function'?ok(msgs.length):ok;if(foi)msgs.push({t,q});return foi},cabecalho:async({vazio})=>'Aviso.'+(vazio?' Nada novo.':''),limiteMs:300,...over});
  return{r,st,msgs,a,entrega:x=>{ok=x}};
}

test('horas: duas janelas de leitura, com a que falhou devendo até dar certo',()=>{
  assert.equal(H.devida(sp('2027-01-04',5,59),sp('2027-01-03',15,5)),false);assert.equal(H.devida(sp('2027-01-04',6),sp('2027-01-03',15,5)),true);
  assert.equal(H.devida(sp('2027-01-04',14,59),sp('2027-01-04',6,1)),false);assert.equal(H.devida(sp('2027-01-04',15),sp('2027-01-04',6,1)),true);
  assert.equal(H.devida(sp('2027-01-04',22),sp('2027-01-04',6,1)),true);assert.equal(H.devida(sp('2027-01-04',22),null),true);
  assert.deepEqual([0,1,3,4].map(h=>H.naPausa(sp('2027-01-04',h,30))),[false,true,true,false]);
  assert.equal(H.voltaNova(sp('2027-01-05',3),sp('2027-01-04',4)),false);assert.equal(H.voltaNova(sp('2027-01-05',4),sp('2027-01-04',4)),true);assert.equal(H.voltaNova(sp('2027-01-05',23),sp('2027-01-05',4)),false);
});

test('um dia inteiro: a vigia lê duas vezes, não dezessete',async()=>{
  const {createDjenVigia}=require('../lib/djen-vigia');let t=sp('2027-01-04',0),ultima=sp('2027-01-03',15,2).toISOString();const lidas=[],falou=[];
  const v=createDjenVigia({records:recs(),processStore:{},oabs:()=>[{oab:'1',uf:'MG'}],now:()=>t,devida:H.devida,calado:true,notify:async x=>falou.push(x),
    sbReq:async()=>({ok:true,status:200,body:[{last_success_at:ultima}]}),syncDjen:async()=>{lidas.push(H.hora(t));ultima=t.toISOString();return{ok:true}}});
  for(;t<sp('2027-01-05',0);t=new Date(t.getTime()+10*60e3))await v.tick();
  assert.deepEqual(lidas,[6,15]);assert.deepEqual(falou,[]);
});

test('Diário fora do ar: tenta de novo sem insistir e lê assim que volta',async()=>{
  const {createDjenVigia}=require('../lib/djen-vigia');let t=sp('2027-01-04',6),ultima=sp('2027-01-03',15,2).toISOString(),n=0,bom=false;
  const v=createDjenVigia({records:recs(),processStore:{},oabs:()=>[{oab:'1',uf:'MG'}],now:()=>t,devida:H.devida,calado:true,
    sbReq:async()=>({ok:true,status:200,body:[{last_success_at:ultima}]}),syncDjen:async()=>{n++;if(!bom)throw new Error('fora');ultima=t.toISOString();return{ok:true}}});
  for(;t<sp('2027-01-04',14);t=new Date(t.getTime()+10*60e3))await v.tick();
  assert.ok(n>=8&&n<=10,'seis seguidas e depois de duas em duas horas: '+n);bom=true;for(;t<sp('2027-01-04',16,30);t=new Date(t.getTime()+10*60e3))await v.tick();
  assert.ok(Date.parse(ultima)>=sp('2027-01-04',14).getTime());
});

test('aviso: tudo junto numa mensagem, uma vez, às 9h; antes disso fica na fila',async()=>{
  const c=aviso(),marcou=[];const fonte=(nome,texto,ids)=>({nome,rodar:async()=>{if(await c.a.notificar(nome,texto,ids)===true)marcou.push(nome)}});
  const a=createAvisoDoDia({records:c.r,now:()=>c.st.t,enviar:async(t,q)=>{c.msgs.push({t,q});return true},cabecalho:async()=>'Aviso.',fontes:[{nome:'p',rodar:async()=>{if(await a.notificar('p','Perícia amanhã')===true)marcou.push('p')}},{nome:'n',rodar:async()=>{if(await a.notificar('n','2 publicações',{ids:['7','8'],todas:['7','8']})===true)marcou.push('n')}},{nome:'v',rodar:async()=>{}}]});
  c.st.t=sp('2027-01-04',7);assert.equal(await a.juntar('Cópia falhou',['9']),true);await a.juntar('Cópia falhou',['9']);assert.equal((await a.tick()).skipped,'fora_horario');assert.equal(c.msgs.length,0);
  c.st.t=sp('2027-01-04',9,3);assert.equal((await a.tick()).ok,true);
  assert.equal(c.msgs.length,1);assert.equal(c.msgs[0].t,'Aviso.\n\nPerícia amanhã\n\n2 publicações\n\nCópia falhou');assert.deepEqual(c.msgs[0].q.todas,['7','8','9']);assert.deepEqual(marcou,['p','n']);
  c.st.t=sp('2027-01-04',16);await a.juntar('Chegou à tarde');assert.equal((await a.tick()).skipped,'ja_enviado');assert.equal(c.msgs.length,1);
  c.st.t=sp('2027-01-05',9);await a.tick();assert.equal(c.msgs.length,2);assert.match(c.msgs[1].t,/Chegou à tarde/);assert.doesNotMatch(c.msgs[1].t,/Cópia/);void fonte;
});

test('não entregou: ninguém marca como avisado, nada se perde e sai na tentativa seguinte',async()=>{
  const c=aviso();let marcou=0;const a=createAvisoDoDia({records:c.r,now:()=>c.st.t,enviar:async t=>{if(!c.liga)return false;c.msgs.push(t);return true},fontes:[{nome:'n',rodar:async()=>{if(!marcou&&await a.notificar('n','nova')===true)marcou++}}]});
  await a.juntar('fila');assert.equal((await a.tick()).ok,false);assert.equal(marcou,0);assert.equal(a.enviadoHoje(),false);
  c.liga=true;c.st.t=sp('2027-01-04',9,10);assert.equal((await a.tick()).ok,true);assert.equal(marcou,1);assert.equal(c.msgs.length,1);assert.match(c.msgs[0],/nova[^]*fila/);assert.equal(a.enviadoHoje(),true);
});

test('quem manda várias partes segue na mesma hora; se a segunda falha, só ela volta',async()=>{
  const r=recs(),msgs=[],feitas=new Set();let t=sp('2027-01-04',9),falha=true;
  const a=createAvisoDoDia({records:r,now:()=>t,enviar:async x=>{if(/parte 2/.test(x)&&falha)return false;msgs.push(x);return true},fontes:[{nome:'n',rodar:async()=>{for(const p of['parte 1','parte 2'])if(!feitas.has(p)){if(await a.notificar('n',p)!==true)return;feitas.add(p)}}}]});
  assert.equal((await a.tick()).ok,false);assert.deepEqual([...feitas],['parte 1']);falha=false;t=sp('2027-01-04',9,10);
  assert.equal((await a.tick()).ok,true);assert.deepEqual([...feitas],['parte 1','parte 2']);assert.equal(msgs.filter(x=>/parte 1/.test(x)).length,1);assert.match(msgs[1],/Continuação/);
});

test('banco fora: a fila fica na memória e o aviso sai uma vez',async()=>{
  const c=aviso();c.r.fora(true);assert.equal(await c.a.juntar('Banco parou'),true);await c.a.tick();assert.equal(c.msgs.length,1);assert.match(c.msgs[0].t,/Banco parou/);
  c.r.fora(false);c.st.t=sp('2027-01-04',9,10);assert.equal((await c.a.tick()).skipped,'ja_enviado');
});

test('dia de semana sem novidade avisa que está vivo; fim de semana sem novidade fica quieto; reinício não repete',async()=>{
  const c=aviso();await c.a.tick();assert.equal(c.msgs[0].t,'Aviso. Nada novo.');
  const b=createAvisoDoDia({records:c.r,now:()=>c.st.t,enviar:async t=>{c.msgs.push(t);return true}});assert.equal((await b.tick()).skipped,'ja_enviado');
  c.st.t=sp('2027-01-09',9);await c.a.tick();assert.equal(c.msgs.length,1,'sábado');c.st.t=sp('2027-01-10',9);await c.a.juntar('prazo');await c.a.tick();assert.equal(c.msgs.length,2,'domingo com assunto');
});

test('Diário do dia não lido: espera uma hora e depois sai dizendo isso; LEX que acordou tarde avisa ao acordar',async()=>{
  const c=aviso({pronto:async()=>false,cabecalho:async()=>'ATENÇÃO: não li o Diário.'});c.st.t=sp('2027-01-04',9,50);assert.equal((await c.a.tick()).skipped,'esperando_leitura');
  c.st.t=sp('2027-01-04',10);await c.a.tick();assert.match(c.msgs[0].t,/ATENÇÃO/);
  const d=aviso();d.st.t=sp('2027-01-04',13,20);await d.a.tick();assert.equal(d.msgs.length,1);
});

test('fonte travada não segura o aviso dos outros',async()=>{
  const c=aviso(),a=createAvisoDoDia({records:c.r,now:()=>c.st.t,limiteMs:60,enviar:async t=>{c.msgs.push(t);return true},fontes:[{nome:'x',rodar:()=>new Promise(()=>{})},{nome:'n',rodar:()=>a.notificar('n','prazo amanhã')}]});
  await a.tick();assert.match(c.msgs[0],/prazo amanhã/);
});

test('fonte lenta não espera o dia seguinte: sai numa continuação; travada, desiste após três',async()=>{
  const c=aviso();let solta,n=0;const a=createAvisoDoDia({records:c.r,now:()=>c.st.t,limiteMs:40,enviar:async t=>{c.msgs.push(t);return true},fontes:[{nome:'n',rodar:async()=>{n++;if(n===1){await new Promise(r=>{solta=r});await a.notificar('n','publicação com prazo curto')}}}]});
  await a.tick();assert.equal(c.msgs.length,1);solta();await new Promise(r=>setTimeout(r,5));
  c.st.t=sp('2027-01-04',9,10);await a.tick();assert.equal(c.msgs.length,2);assert.match(c.msgs[1],/Continuação[^]*prazo curto/);c.st.t=sp('2027-01-04',9,20);assert.equal((await a.tick()).skipped,'ja_enviado');
  const d=aviso();let v=0;const b=createAvisoDoDia({records:d.r,now:()=>d.st.t,limiteMs:20,enviar:async t=>{d.msgs.push(t);return true},fontes:[{nome:'x',rodar:()=>{v++;return new Promise(()=>{})}}]});
  for(let m=0;m<100;m+=10){d.st.t=sp('2027-01-04',9,0+m);await b.tick()}assert.equal(d.msgs.length,1);assert.equal(v,4);d.st.t=sp('2027-01-05',9);await b.tick();assert.equal(d.msgs.length,2);
});

test('texto longo é dividido sem perder linha',()=>{
  const l=Array.from({length:300},(_,i)=>'linha '+i+' '+'x'.repeat(30)),m=emMensagens([{texto:'topo',ids:[]},{texto:l.join('\n'),ids:['1']},{texto:'y'.repeat(9000),ids:['2']}]);
  assert.ok(m.every(x=>x.texto.length<=3700));const tudo=m.map(x=>x.texto).join('\n');for(const x of l)assert.ok(tudo.includes(x));assert.equal((tudo.match(/y/g)||[]).length,9000);assert.deepEqual(m.flatMap(x=>x.ids),['1','2']);
});

test('perícia de amanhã que chegou depois do aviso sai na hora; a da semana espera o aviso',async()=>{
  const {createLembreteCompromissos,KEY:AG}=require('../lib/lembrete-compromissos');const r=recs(),t=sp('2027-01-06',15,10),na=[],fila=[];
  const x=(k,data)=>({chave:k+'|pericia',tipo:'pericia',data,hora:'11:12',cliente:'ANA MODELO',numero:'1',tribunal:'TRF1',saiu:'2027-01-06',djen_id:k});
  r.m.set(AG,{enviados:{},itens:{'a|pericia':x('a','2027-01-07'),'b|pericia':x('b','2027-01-12')}});
  const l=createLembreteCompromissos({records:r,sbReq:async()=>({ok:true,status:200,body:[]}),notify:async q=>{fila.push(q);return true},now:()=>t});
  await l.tick({urgente:async q=>{na.push(q);return true}});await l.tick({urgente:async q=>{na.push(q);return true}});
  assert.equal(na.length,1);assert.match(na[0],/amanhã/);assert.doesNotMatch(na[0],/12\/01/);assert.equal(fila.length,0);await l.tick();assert.equal(fila.length,1);assert.match(fila[0],/12\/01/);
});

test('o servidor dorme de madrugada e tem quem o acorde antes da leitura das 6h',async()=>{
  const {createKeepAwake}=require('../lib/keep-awake');let t=sp('2027-01-05',2),n=0;const k=createKeepAwake({url:'https://x.example',pausa:()=>H.naPausa(t),fetchImpl:async()=>{n++;return{ok:true}}});
  await k.tick();assert.equal(n,0);t=sp('2027-01-05',4,1);await k.tick();assert.equal(n,1);
  const v=JSON.parse(fs.readFileSync('vercel.json','utf8')),hs=v.crons.map(c=>{const m=/^0 (\d+) \* \* \*$/.exec(c.schedule);assert.ok(m,'plano grátis: uma vez por dia cada');assert.equal(c.path,'/api/lex/acordar');return(Number(m[1])+21)%24});
  assert.ok(hs.filter(h=>h>=H.PAUSA[1]&&h<H.LEITURAS[0]).length>=2);assert.ok(hs.includes(H.LEITURAS[1]));assert.ok(hs.every(h=>!(h>=H.PAUSA[0]&&h<H.PAUSA[1])));
  assert.equal(require('../api/lex/acordar').SERVIDOR,require('../lib/djen-passagem').SERVIDOR_LEX);
});

test('bot.js: o que parte do LEX vai para o aviso; resposta e tarefa pedida saem na hora',()=>{
  const s=fs.readFileSync('bot.js','utf8');
  assert.match(s,/!opts\?\.agora&&!opts\?\.daMesa&&!_emConversa\.getStore\(\)\)\{const ok=await avisoDoDia\.juntar\(texto\)/);
  assert.match(s,/adapter:msg=>_emConversa\.run\(true,\(\)=>adapterTelegram\(msg\)\)/);assert.match(s,/avisarTitular\(notice,\{agora:true\}\)/);
  assert.match(s,/if\(AVISO_UNICO\) avisoDoDia\.start\(\)/);assert.match(s,/devida:Horarios\.devida,calado:true/);assert.equal(KEY,'lex_aviso_do_dia');
});
