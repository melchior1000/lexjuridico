'use strict';
// Pesquisa com a busca na web da Anthropic. A busca roda do lado deles e volta na mesma resposta.
const {tetoComFolga,MARCA}=require('./resposta-completa');
async function pesquisarNaWeb({chamar,messages,system,maxTok,opts={},modeloPadrao,esperar=ms=>new Promise(r=>setTimeout(r,ms))}){
  const maxLoops=opts?.maxLoops||4,modelo=opts?.modelo||modeloPadrao;
  const webTool={type:'web_search_20250305',name:'web_search',max_uses:Number.isFinite(opts?.maxUses)?opts.maxUses:5};
  if(Array.isArray(opts?.allowedDomains)&&opts.allowedDomains.length)webTool.allowed_domains=opts.allowedDomains;
  let conv=messages.slice(),ultima=null;
  const buscas=[],textos=[],blocos=[],usos=[]; // blocos: tudo o que a busca devolveu, a prova de onde veio cada julgado
  for(let volta=0;volta<maxLoops;volta++){
    const pay={model:modelo,max_tokens:tetoComFolga(modelo,maxTok||4000),tools:[webTool],messages:conv,...(system?{system}:{})};
    let r;
    try{r=await chamar(pay)}catch(e){
      if(!/overloaded|529/i.test(String(e.message||'')))throw e;
      await esperar(8000);r=await chamar(pay);
    }
    if(r?.error)throw new Error(r.error.message||JSON.stringify(r.error));
    if(!r||!Array.isArray(r.content))throw new Error('Resposta vazia da IA (web_search).');
    if(r.stop_reason==='refusal')throw Object.assign(new Error('A IA recusou esta pesquisa. Reformule o tema.'),{code:'IA_RECUSOU'});
    ultima=r;blocos.push(...r.content);usos.push(r.usage||null);
    for(const b of r.content){
      if(b.type==='text'&&b.text)textos.push(b.text);
      if(b.type==='server_tool_use'&&b.name==='web_search')buscas.push({query:b.input?.query||'',id:b.id});
    }
    // Busca longa: a Anthropic pausa e pede o conteúdo de volta para seguir. Antes a pesquisa acabava aqui, pela metade.
    if(r.stop_reason!=='pause_turn')break;
    conv=[...conv,{role:'assistant',content:r.content}];
  }
  if(['max_tokens','pause_turn'].includes(ultima?.stop_reason))textos.push(MARCA);
  return{texto:textos.join('\n\n'),buscas,stop_reason:ultima?ultima.stop_reason:null,raw:ultima?{...ultima,content:blocos}:null};
}
module.exports={pesquisarNaWeb};
