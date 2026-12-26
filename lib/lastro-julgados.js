'use strict';
// LASTRO: de onde veio cada julgado, súmula ou tema que a IA citou.
// - Na pesquisa: o número só tem fonte se apareceu no que a busca devolveu de um site OFICIAL.
// - Na minuta do escritório: o número só tem fonte se está no material do caso.
// Sem fonte não quer dizer falso: quer dizer que ninguém conferiu. O LEX diz isso e o advogado confere.
const {extrairCitacoes,auditarCitacoes}=require('./citation-audit');
const {isOfficialLegalUrl}=require('./legal-quality');
const TIPOS=new Set(['julgado','sumula','tema']);
const digitos=s=>String(s||'').replace(/\D/g,'');
function partes(c){
  const chave=c.chave,vinculante=/Vinculante/.test(chave);
  if(c.tipo==='julgado')return{tipo:'julgado',n:digitos(chave.replace(/\/[A-Z]{2}$/,''))};
  const m=chave.match(/(\d+)(?:\s+([A-Z]+))?$/)||[];
  return{tipo:c.tipo+(vinculante?'-v':''),n:String(Number(m[1])),corte:m[2]||null};
}
const mesma=(a,b)=>a.tipo===b.tipo&&a.n===b.n&&(!a.corte||!b.corte||a.corte===b.corte);
// O número também aparece no endereço das páginas do STJ: "sumula=298", "cod_tema_inicial=1234", "num=2091805".
function doEndereco(url){
  let u;try{u=decodeURIComponent(String(url||''));}catch{u=String(url||'');}
  const out=[],corte=/(?:^|\.)stj\.jus\.br/i.test((u.match(/^https:\/\/([^/]+)/)||[])[1]||'')?'STJ':/stf\.jus\.br/i.test(u)?'STF':null;
  for(const m of u.matchAll(/sumula=(\d{1,3})\b/gi))out.push({tipo:'sumula',n:String(Number(m[1])),corte});
  for(const m of u.matchAll(/(?:cod_tema_inicial|numeroTema|[?&]tema)='?(\d{1,4})\b/gi))out.push({tipo:'tema',n:String(Number(m[1])),corte});
  for(const m of u.matchAll(/(?:num|numeroProcesso|processo|termo)(?:%3D|=)["'\s]*(?:[A-Za-z]+\s*)?(\d{5,})/gi))out.push({tipo:'julgado',n:m[1]});
  return out;
}
function conferirLastro(resposta,fontes){
  const oficiais=(Array.isArray(fontes)?fontes:[]).filter(f=>isOfficialLegalUrl(f?.url));
  const achadas=oficiais.flatMap(f=>[...extrairCitacoes([f.titulo,f.trecho].filter(Boolean).join('\n')).filter(c=>TIPOS.has(c.tipo)).map(partes),...doEndereco(f.url)].map(p=>({...p,url:f.url})));
  const com_lastro=[],sem_lastro=[];
  for(const c of extrairCitacoes(resposta).filter(c=>TIPOS.has(c.tipo))){
    const p=partes(c),f=achadas.find(a=>mesma(a,p));
    (f?com_lastro:sem_lastro).push({chave:c.chave,trecho:c.trecho,...(f?{url:f.url}:{})});
  }
  return{com_lastro,sem_lastro,ok:sem_lastro.length===0,fontes_oficiais:oficiais.length};
}
// Junta tudo o que a busca devolveu (título, endereço e trecho citado) nas respostas da API.
function fontesDaBusca(blocos){
  const out=[];
  for(const b of Array.isArray(blocos)?blocos:[]){
    for(const c of Array.isArray(b?.citations)?b.citations:[])if(c?.url)out.push({url:c.url,titulo:c.title||'',trecho:c.cited_text||''});
    if(b?.type==='web_search_tool_result'&&Array.isArray(b.content))for(const r of b.content)if(r?.url)out.push({url:r.url,titulo:r.title||'',trecho:''});
  }
  return out;
}
const lista=(itens,max=12)=>itens.slice(0,max).map(x=>x.chave).join('; ')+(itens.length>max?' e mais '+(itens.length-max):'');
function avisoDaPesquisa(r){
  if(!r.sem_lastro.length)return'';
  return'CONFIRA ANTES DE USAR: não achei em página oficial, nesta pesquisa, o número de '+lista(r.sem_lastro)+'. Isso não prova que não existe; prova que não foi conferido.';
}
// Nossa minuta: citação que não veio do material do caso e erro que se prova sem opinião.
function conferirMinuta(texto,material){
  const a=auditarCitacoes(texto),noCaso=extrairCitacoes(material).filter(c=>TIPOS.has(c.tipo)).map(partes);
  const fora=a.citacoes.filter(c=>TIPOS.has(c.tipo)&&!noCaso.some(m=>mesma(m,partes(c)))).map(c=>({chave:c.chave,trecho:c.trecho}));
  return{total:a.total,erros:a.sinais,fora_do_material:fora,ok:!a.sinais.length&&!fora.length};
}
// fonte: conferência no tribunal (lib/conferir-na-fonte.js). O que ela confirmou sai do aviso; o que difere vai para a frente.
function avisoDaMinuta(c,fonte=null){
  const achado=k=>(fonte?.itens||[]).find(i=>i.chave===k),difere=(fonte?.itens||[]).filter(i=>i.resultado==='difere');
  const pendentes=c.fora_do_material.filter(x=>!['confere','difere'].includes(achado(x.chave)?.resultado));
  return[difere.length?'NÃO BATE COM O TRIBUNAL: '+difere.slice(0,8).map(i=>i.chave+' ('+i.diferencas.map(d=>d.campo).join(', ')+')').join('; ')+'.':'',
    c.erros.length?'CORRIJA: '+c.erros.slice(0,8).map(e=>e.chave+' ('+e.motivo+')').join('; ')+'.':'',
    pendentes.length?'CONFIRA NA FONTE antes de usar: '+lista(pendentes)+'. Não estão no material do caso'+(fonte?' e não consegui confirmar no tribunal':'')+'.':''].filter(Boolean).join(' ');
}
module.exports={conferirLastro,fontesDaBusca,avisoDaPesquisa,conferirMinuta,avisoDaMinuta};
