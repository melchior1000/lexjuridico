'use strict';
// Notas da parte da prova que NÃO usa IA: leitura do prazo, citações da peça, conferência do laudo
// e lastro da pesquisa. Cada nota devolve {ok, porque}: o "porque" diz o que falhou, em português.
const path=require('node:path');
const RAIZ=path.join(__dirname,'..','..');
const lib=(nome,raiz=RAIZ)=>{const alvo=path.join(raiz,'lib',nome);try{return require(alvo);}catch(e){if(e.code==='MODULE_NOT_FOUND'&&String(e.message).includes(nome))return null;throw e;}};

// A escolha do candidato é da IA; aqui ela é substituída por uma escolha óbvia (há um só candidato).
// Com zero ou mais de um, a conta não pode sair sozinha.
async function notaPrazo(caso,raiz){
  const D=lib('deadline-suggestion',raiz),e=caso.espera;
  const r=await D.buildDeadlineSuggestion({
    communication:{texto:caso.texto,tribunal:caso.tribunal,data_disponibilizacao:caso.data_disponibilizacao,tipo:'Intimação'},
    aiAnalyze:async({candidates})=>({candidate_index:candidates.length===1?0:null,regime:caso.regime,confidence:1})
  });
  const dias=(r.candidates||[]).map(c=>c.dias);
  // Aviso é parte da nota: o esperado tem de aparecer, e o que ninguém pediu é alarme falso.
  const avisos=r.alertas||[r.alerta].filter(Boolean),querido=e.alertas||[];
  const calou=querido.filter(a=>!avisos.includes(a)),sobrou=avisos.filter(a=>!querido.includes(a));
  if(calou.length)return{ok:false,porque:'calou: devia avisar "'+calou.join('", "')+'"'};
  if((!e.tipo||e.alertas)&&sobrou.length)return{ok:false,porque:'aviso sem motivo: '+sobrou.join(', ')};
  if(e.data&&r.data_marcada!==e.data)return{ok:false,porque:'data marcada '+(r.data_marcada||'não lida')+'; o certo é '+e.data};
  if(!e.tipo){
    if(r.dias!==e.dias)return{ok:false,porque:'não achou o prazo de '+e.dias+' dias (achou: '+(dias.join(', ')||'nada')+')'};
    return r.due_at_proposto===e.vence?{ok:true}:{ok:false,porque:'data '+r.due_at_proposto+'; o certo é '+e.vence};
  }
  if(r.due_at_proposto)return{ok:false,porque:'calculou '+r.due_at_proposto+' onde não podia'};
  if(e.tipo==='avisa')return{ok:true};
  if(e.tipo==='nenhum_prazo')return dias.length||r.alerta?{ok:false,porque:'viu prazo onde não há: '+(dias.join(', ')||r.alerta)}:{ok:true};
  if(e.tipo==='dois_prazos')return e.dias.every(d=>dias.includes(d))?{ok:true}:{ok:false,porque:'achou '+(dias.join(', ')||'nada')+'; são dois: '+e.dias.join(' e ')};
  if(e.tipo==='sem_data_calculada')return r.dias===e.dias&&r.modo===e.modo?{ok:true}:{ok:false,porque:'não reconheceu '+e.dias+' dias '+e.modo};
  // prazo_em_horas e prazo_sem_numero: não há data, mas o LEX tem de avisar em vez de calar.
  return r.alerta===e.tipo?{ok:true}:{ok:false,porque:'calou: devia avisar "'+e.tipo+'"'};
}

const chave=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim();
const bate=(achada,esperada)=>{const a=chave(achada),e=chave(esperada);return a===e||a.startsWith(e+' ')||a.startsWith(e+'/')||a.endsWith(' '+e);};
function notaPeca(caso,raiz){
  const r=lib('citation-audit',raiz).auditarCitacoes(caso.texto),e=caso.espera;
  const achadas=r.citacoes.map(c=>c.chave),acusadas=r.sinais.map(s=>s.chave);
  const faltou=e.achar.filter(x=>!achadas.some(a=>bate(a,x)));
  const naoAcusou=e.acusar.filter(x=>!acusadas.some(a=>bate(a,x)));
  const injusta=acusadas.filter(a=>!e.acusar.some(x=>bate(a,x)));
  const sobra=e.achar.length?[]:achadas;
  const p=[faltou.length&&'não viu: '+faltou.join(', '),naoAcusou.length&&'não apontou o erro: '+naoAcusou.join(', '),injusta.length&&'acusou o que está certo: '+injusta.join(', '),sobra.length&&'viu citação onde não há: '+sobra.join(', ')].filter(Boolean);
  return p.length?{ok:false,porque:p.join('; ')}:{ok:true};
}

function notaPericia(caso,raiz){
  const r=lib('pericial-standard',raiz).validatePericialDeliverable(caso.texto,{requireSources:true}),e=caso.espera;
  if(e.aprovado)return r.ok?{ok:true}:{ok:false,porque:'barrou laudo certo: '+r.problems.join(', ')};
  if(r.ok)return{ok:false,porque:'deixou passar: '+e.problema};
  return r.problems.includes(e.problema)?{ok:true}:{ok:false,porque:'barrou por outro motivo: '+r.problems.join(', ')};
}

// Áreas novas: sem o módulo, a resposta é "não existe", que não conta como erro nem como acerto.
function notaPesquisa(caso,raiz){
  const M=lib('lastro-julgados',raiz);if(!M)return{ok:null,porque:'o LEX ainda não tem esta conferência'};
  const r=M.conferirLastro(caso.resposta,caso.fontes_oficiais),e=caso.espera;
  const sem=r.sem_lastro.map(x=>x.chave),com=r.com_lastro.map(x=>x.chave);
  const p=[...e.sem_lastro.filter(x=>!sem.some(a=>bate(a,x))).map(x=>'não avisou que '+x+' está sem fonte'),...e.com_lastro.filter(x=>!com.some(a=>bate(a,x))).map(x=>'não reconheceu a fonte de '+x)];
  return p.length?{ok:false,porque:p.join('; ')}:{ok:true};
}
function notaJulgado(caso,raiz){
  const M=lib('vigia-julgados',raiz);if(!M)return{ok:null,porque:'o LEX ainda não tem este acompanhamento'};
  const n=M.normalizarJulgado(caso.julgado);
  if(caso.espera.descartado)return n.ok?{ok:false,porque:'aceitou julgado sem '+caso.espera.descartado}:n.faltando.includes(caso.espera.descartado)?{ok:true}:{ok:false,porque:'descartou por outro motivo: '+n.faltando.join(', ')};
  if(!n.ok)return{ok:false,porque:'descartou julgado completo: '+n.faltando.join(', ')};
  const achou=M.cruzar([n.julgado],caso.processos).map(x=>String(x.processo_id)).sort(),quer=caso.espera.processos.map(String).sort();
  return JSON.stringify(achou)===JSON.stringify(quer)?{ok:true}:{ok:false,porque:'ligou a ['+achou+']; o certo é ['+quer+']'};
}
module.exports={notaPrazo,notaPeca,notaPericia,notaPesquisa,notaJulgado,bate,RAIZ};

// Citação na fonte: o STJ é imitado por uma amostra gravada (evals/prova/fonte-oficial), lida pelo mesmo
// caminho da produção (página, arquivo do mês, CSV e PDF). Nenhuma rede.
const AMOSTRA=path.join(RAIZ,'evals','prova','fonte-oficial');
function stjDeAmostra(S,{foraDoAr=false}={}){
  const fs=require('node:fs'),ler=f=>fs.readFileSync(path.join(AMOSTRA,f)),id=(n)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const meses=Array.from({length:55},(_,i)=>new Date(Date.UTC(2022,5+i,0)).toISOString().slice(0,10).replace(/-/g,''));
  const pagina=slug=>meses.map((m,i)=>'<a href="https://dadosabertos.web.stj.jus.br/dataset/'+id(Object.keys(S.ORGAOS).indexOf(slug))+'/resource/'+id(i)+'/download/'+m+'.json">'+m+'</a>').join('\n');
  const fetchImpl=async url=>{
    if(foraDoAr)throw new Error('sem rede');
    let corpo;
    if(url===S.URLS.temas)corpo=ler('temas.csv');else if(url===S.URLS.processos)corpo=ler('processos.csv');else if(url===S.URLS.sumulas)corpo=ler('sumulas.txt');
    else if(/espelhos-de-acordaos-/.test(url))corpo=Buffer.from(pagina(url.split('espelhos-de-acordaos-')[1]));
    else{const m=url.match(/dataset\/[0-9a-f-]*?(\d{12})\/resource\/.*\/download\/(\d{6})\d{2}\.json$/),f=m&&Object.keys(S.ORGAOS)[Number(m[1])]+'-'+m[2]+'.json';corpo=f&&fs.existsSync(path.join(AMOSTRA,f))?ler(f):Buffer.from('[]')}
    return{ok:true,url,headers:{get:()=>null},arrayBuffer:async()=>corpo};
  };
  return S.criarLeitorSTJ({fetchImpl,pdfParser:async b=>({text:Buffer.from(b).toString('utf8'),numpages:1})});
}
async function notaFonte(caso,raiz){
  const F=lib('conferir-na-fonte',raiz),S=lib('stj-dados-abertos',raiz);if(!F||!S)return{ok:null,porque:'o LEX ainda não confere citação no tribunal'};
  const r=await F.conferirNaFonte(caso.texto,{stj:stjDeAmostra(S,{foraDoAr:!!caso.fora_do_ar})}),p=[];
  for(const e of caso.espera){
    const i=r.itens.find(x=>x.chave===e.chave);
    if(!i){p.push('não viu '+e.chave);continue}
    if(i.resultado!==e.resultado)p.push(e.chave+': disse "'+i.resultado+'"; o certo é "'+e.resultado+'" ('+(i.motivo||i.diferencas.map(d=>d.campo).join(', '))+')');
    else if(e.campo&&!i.diferencas.some(d=>d.campo===e.campo))p.push(e.chave+': apontou '+i.diferencas.map(d=>d.campo).join(', ')+' em vez de '+e.campo);
    else if(e.codigo&&i.codigo!==e.codigo)p.push(e.chave+': motivo '+i.codigo+' em vez de '+e.codigo);
  }
  if(r.itens.length!==caso.espera.length)p.push('conferiu '+r.itens.length+' citações; são '+caso.espera.length);
  return p.length?{ok:false,porque:p.join('; ')}:{ok:true};
}
Object.assign(module.exports,{notaFonte,stjDeAmostra});
