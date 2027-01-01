'use strict';
// =====================================================================
// TRAVA DE PUBLICAÇÃO
// ---------------------------------------------------------------------
// O Render publica assim que algo entra na versão principal, sem olhar se os testes do GitHub passaram. Esta trava
// roda dentro da instalação do servidor ("postinstall" do package.json): se um teste crítico falhar, a instalação
// falha, o Render cancela a publicação e a versão que estava no ar continua atendendo.
//  - só age no Render (RENDER=true) ou com --sempre; nas outras instalações não faz nada;
//  - os testes rodam sem nenhuma chave do servidor: o ambiente passado a eles é montado do zero;
//  - teste que falha barra. Não conseguir rodar (sem memória, tempo esgotado) avisa e deixa passar, porque os testes
//    completos já rodam no GitHub e o servidor não pode ficar preso por causa da própria trava;
//  - LEX_TRAVA_PUBLICACAO=0 desliga.
// =====================================================================
const {spawnSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');
const RAIZ=path.join(__dirname,'..');
// Prazo, Diário, entrada, Telegram, cópia e separação entre escritórios. Só testes que não dependem de banco nem rede.
const CRITICOS=Object.freeze(['djen','djen-monitor','djen-alerts','intimacoes-sem-atraso','diario-sem-lacuna','diario-por-numero','diario-por-sao-paulo',
  'prazos-no-dia','prazo-nao-some','publicacoes-e-conta-de-prazo','forensic-calendar','deadline-authorization','deadline-suggestion','deadline-truth',
  'lembrete-compromissos','entrada-tentativas','security','contas-e-revogar','sessao-renovacao','telegram-poller','telegram-nao-atendida',
  'copia-carteira','tenant-supabase','tenant-guard']);
const LIMITE_MS=4*60*1000;

function deveRodar(env=process.env,args=process.argv.slice(2)){
  if(args.includes('--sempre'))return true;
  return env.RENDER==='true'&&env.LEX_TRAVA_PUBLICACAO!=='0';
}
// Nada do servidor passa: nem banco, nem Telegram, nem IA.
function ambienteLimpo(env=process.env){
  const limpo={NODE_ENV:'test',TZ:'UTC'};
  for(const k of['PATH','HOME','TMPDIR','SystemRoot'])if(env[k])limpo[k]=env[k];
  return limpo;
}
function decidir(r){
  if(!r||r.error||r.signal||r.status==null)return{barra:false,motivo:'não consegui rodar os testes ('+(r?.error?.code||r?.signal||'sem resposta')+'); sigo, porque o GitHub já os roda'};
  return r.status===0?{barra:false,motivo:'testes críticos aprovados'}:{barra:true,motivo:'um teste crítico falhou; esta versão não vai ao ar'};
}
function rodar({run=spawnSync,env=process.env,log=console.log}={}){
  const arquivos=CRITICOS.map(n=>path.join('test',n+'.test.js')),faltam=arquivos.filter(a=>!fs.existsSync(path.join(RAIZ,a)));
  if(faltam.length){log('[trava] teste crítico não encontrado: '+faltam.join(', '));return 1}
  const d=decidir(run(process.execPath,['--test','--test-reporter=spec',...arquivos],{cwd:RAIZ,env:ambienteLimpo(env),stdio:'inherit',timeout:LIMITE_MS}));
  log('[trava] '+d.motivo+'.');
  return d.barra?1:0;
}
if(require.main===module&&deveRodar())process.exitCode=rodar();
module.exports={CRITICOS,deveRodar,ambienteLimpo,decidir,rodar};
