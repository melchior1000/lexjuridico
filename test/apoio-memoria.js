'use strict';
// Banco de registros na memória para os testes: a mesma interface de lib/record-store.js.
function memoria(inicial={}){
  const m=new Map(Object.entries(inicial).map(([k,v])=>[k,structuredClone(v)])),ordem=[];let trava=Promise.resolve();
  const toque=k=>{const i=ordem.indexOf(k);if(i>=0)ordem.splice(i,1);ordem.unshift(k)};
  const casar=p=>ordem.filter(k=>k.startsWith(p)).concat([...m.keys()].filter(k=>k.startsWith(p)&&!ordem.includes(k)));
  return{mapa:m,
    async read(k){return m.has(k)?{value:structuredClone(m.get(k)),stamp:'x'}:null},
    async list(p){return casar(p).slice(0,100).map(k=>structuredClone(m.get(k)))},
    async listFields(p,campos,{limit=100}={}){return casar(p).slice(0,limit).map(k=>({chave:k,...Object.fromEntries(campos.map(c=>[c,m.get(k)?.[c]==null?null:String(m.get(k)[c])]))}))},
    change(k,f){const vez=trava.then(async()=>{const v=await f(m.has(k)?structuredClone(m.get(k)):null);if(v===undefined)return m.has(k)?structuredClone(m.get(k)):undefined;m.set(k,structuredClone(v));toque(k);return structuredClone(v)});trava=vez.catch(()=>{});return vez}};
}
module.exports={memoria};
