'use strict';
// Resposta da IA cortada no teto de tamanho não pode sair como peça pronta.
// O teto da API (max_tokens) soma o raciocínio e o texto. Até 25/12/2026 o LEX não olhava o motivo da
// parada: petição ou laudo cortado no meio ia para a revisão como "minuta pronta", e a escolha de
// prazo (teto de 500) podia voltar vazia. Aqui: folga para o raciocínio nas respostas curtas,
// continuação nas longas e, se ainda assim não terminar, um aviso escrito no próprio texto.
const MARCA='[TEXTO INCOMPLETO: a IA parou antes do fim. Não use como peça pronta.]';
// Pede o fim repetido para emendar sem partir palavra nem juntar duas.
const finalDe=t=>String(t).slice(-60);
const continuar_=t=>'A sua resposta foi cortada pelo limite de tamanho. Comece repetindo exatamente este final, sem aspas, e siga dali até terminar, sem comentar e sem recomeçar: '+finalDe(t);
function emendar(texto,parte){
  if(!texto)return parte;
  const limpa=parte.replace(/^\s+/,'');
  for(let n=60;n>=12;n-=4){const fim=texto.slice(-n).trim(),i=limpa.slice(0,500).indexOf(fim);if(fim.length>=8&&i>=0)return texto.replace(/\s+$/,'')+limpa.slice(i+fim.length)}
  return texto+(/[\s]$/.test(texto)||/^\s/.test(parte)?'':/[A-Za-zÀ-ÿ0-9]$/.test(texto)&&/^[A-Za-zÀ-ÿ0-9]/.test(parte)?' ':'')+parte;
}
// Modelos que raciocinam antes de responder sem precisar pedir (documentação da Anthropic, 25/12/2026).
const raciocina=modelo=>/^claude-(?:opus|sonnet|fable|mythos)-5(?:-|$)|^claude-haiku-5(?:-|$)/.test(String(modelo||''));
function tetoComFolga(modelo,pedido){
  const n=Number(pedido)>0?Number(pedido):2000;
  return raciocina(modelo)&&n<5000?n+3000:n;
}
const textoDe=r=>(Array.isArray(r?.content)?r.content:[]).filter(b=>b?.type==='text').map(b=>b.text||'').join('\n');
// chamar(payload) devolve a resposta crua da API. continuar: só para documento (peça, laudo, JSON longo).
async function completarTexto(chamar,payload,{continuar=true,maxContinuacoes=4}={}){
  const pedido=payload.max_tokens;
  let atual={...payload,max_tokens:tetoComFolga(payload.model,pedido)},texto='',ampliou=false,r;
  for(let i=0;;i++){
    r=await chamar(atual);
    if(r?.stop_reason==='refusal')throw Object.assign(new Error('A IA recusou este pedido. Reformule a ordem ou faça esta parte sem a IA.'),{code:'IA_RECUSOU'});
    const parte=textoDe(r);
    texto=parte?emendar(texto,parte):texto;
    if(r?.stop_reason!=='max_tokens')return{texto,completo:true,resposta:r,chamadas:i+1};
    if(!parte&&!ampliou){ampliou=true;atual={...atual,max_tokens:atual.max_tokens*2};continue;} // gastou tudo raciocinando
    if(!continuar||!parte||i>=maxContinuacoes)return{texto,completo:false,resposta:r,chamadas:i+1};
    atual={...atual,messages:[...atual.messages,{role:'assistant',content:r.content},{role:'user',content:continuar_(texto)}]};
  }
}
const incompleto=texto=>String(texto||'').includes(MARCA);
module.exports={completarTexto,tetoComFolga,raciocina,incompleto,emendar,MARCA};
