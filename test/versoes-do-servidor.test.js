'use strict';
// O servidor tem de rodar as mesmas versões que os testes usaram. Em 28/12/2026 o registro da instalação no Render dizia
// "No lockfile found": ele usa yarn, o projeto só travava as versões para o npm, e o Node era o 26 (os testes, no 22).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const raiz=path.join(__dirname,'..'),ler=f=>fs.readFileSync(path.join(raiz,f),'utf8');
const T=require('../scripts/trava-publicacao');
const pkg=JSON.parse(ler('package.json'));

test('yarn.lock (servidor) e package-lock.json (testes) têm exatamente os mesmos pacotes e versões',()=>{
  const npm=Object.entries(JSON.parse(ler('package-lock.json')).packages).filter(([k,v])=>k&&!v.link).map(([k,v])=>k.split('node_modules/').pop()+'@'+v.version);
  const yarn=ler('yarn.lock').split(/\n(?=\S)/).map(b=>[b.match(/^"?(@?[^@"\s]+)@/),b.match(/\n {2}version "([^"]+)"/)]).filter(([n,v])=>n&&v).map(([n,v])=>n[1]+'@'+v[1]);
  assert.ok(yarn.length>20);
  assert.deepEqual([...new Set(yarn)].sort(),[...new Set(npm)].sort(),'mudou uma dependência: refaça o yarn.lock a partir do package-lock.json (yarn import)');
  for(const [n,faixa] of Object.entries({...pkg.dependencies,...pkg.devDependencies}))assert.ok(new RegExp('(^|[\\n ,"])'+(n+'@'+faixa).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'("?,|"?:)').test(ler('yarn.lock')),n+'@'+faixa+' não está no yarn.lock: o servidor buscaria a versão do dia');
});
test('o Node do servidor é o mesmo dos testes',()=>{
  const maior=pkg.engines.node.match(/^(\d+)\.x$/)?.[1];assert.ok(maior,'engines precisa fixar a versão principal');
  for(const f of fs.readdirSync(path.join(raiz,'.github/workflows')))for(const m of ler('.github/workflows/'+f).matchAll(/node-version:\s*'?(\d+)/g))assert.equal(m[1],maior,f);
});
test('a trava só roda no Render, sem levar nenhuma chave do servidor para os testes',()=>{
  assert.equal(pkg.scripts.postinstall,'node scripts/trava-publicacao.js');
  assert.equal(T.deveRodar({},[]),false);assert.equal(T.deveRodar({RENDER:'true'},[]),true);assert.equal(T.deveRodar({RENDER:'true',LEX_TRAVA_PUBLICACAO:'0'},[]),false);
  assert.deepEqual(T.ambienteLimpo({PATH:'/bin',HOME:'/h',SUPABASE_KEY:'x',TELEGRAM_TOKEN:'x',RENDER:'true'}),{NODE_ENV:'test',TZ:'UTC',PATH:'/bin',HOME:'/h'});
  for(const n of T.CRITICOS)assert.ok(fs.existsSync(path.join(__dirname,n+'.test.js')),n);
});
test('teste que falha barra a publicação; trava que não consegue rodar avisa e deixa passar',()=>{
  const falas=[],com=r=>T.rodar({run:()=>r,env:{},log:x=>falas.push(x)});
  assert.equal(com({status:0}),0);assert.equal(com({status:1}),1);assert.match(falas.at(-1),/não vai ao ar/);
  assert.equal(com({status:null,signal:'SIGTERM'}),0);assert.match(falas.at(-1),/não consegui rodar/);
  assert.equal(com({status:null,error:{code:'ENOMEM'}}),0);
});
