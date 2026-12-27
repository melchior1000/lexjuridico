'use strict';
// =====================================================================
// VARREDURA DOS DOCUMENTOS, SEM IA
// ---------------------------------------------------------------------
// Antes de começar qualquer trabalho com documento de fora, passa um por um: o que é, se deu para ler, se
// parece faltar página, se é da pessoa certa e se cita processo da carteira. Só diz o que está escrito.
// Não corrige, não escolhe e não conclui nada: o que não bate vira aviso para a pessoa olhar.
// =====================================================================
const T=require('./triagem-documentos');
const {hasCnj}=require('./pje-sync'),{formatCnj}=require('./carteira-audit');
const lista=v=>Array.isArray(v)?v:[];
const maius=s=>s?s[0].toUpperCase()+s.slice(1):s;
const nomeCaso=p=>String(p?.nome||p?.partes||p?.cliente||p?.numero||'processo').slice(0,90);

// "Página 3 de 10" escrito no pé da folha: se a maior não chega ao total, pode faltar folha.
function paginasQueFaltam(texto,paginas){
  const por=new Map();
  for(const m of T.norm(String(texto||'').slice(0,400000)).matchAll(/(?:pagina|pag\.?|folha|fls?\.?)\s*(\d{1,3})\s*(?:de|\/)\s*(\d{1,3})\b/g)){const x=Number(m[1]),n=Number(m[2]);if(x<1||n<2||x>n)continue;if(!por.has(n))por.set(n,new Set());por.get(n).add(x)}
  const [n,vistas]=[...por].sort((a,b)=>b[1].size-a[1].size)[0]||[];
  if(!n||vistas.size<2&&!(paginas>1)&&n>1&&!vistas.has(1))return null;
  const maior=Math.max(...vistas);if(maior>=n||paginas>=n)return null;
  return{ate:maior,total:n};
}
// Todas as palavras do nome, inteiras, no mesmo documento.
function temNome(texto,nome){const c=' '+T.palavras(texto)+' ',w=T.palavras(nome).split(' ').filter(x=>x.length>2);return w.length>0&&w.every(x=>c.includes(' '+x+' '))}

// docs: registros do pedido {nome,lido,espera_ia,motivo,rotulo,paginas,cortado,imagem,conferido,sha,atende}; textos: Map sha→texto.
function varrer({pedido={},textos=new Map(),carteira=[]}={}){
  const docs=lista(pedido.docs),avisos=[],documentos=[],achados=new Map(),lidos=docs.filter(d=>d.lido);
  const proprio=pedido.processo_id?lista(carteira).find(p=>String(p.id)===String(pedido.processo_id)):null,alheios=new Set();
  for(const d of docs){
    const t=textos.get(d.sha)||'',obs=[];
    if(d.espera_ia)obs.push('é imagem, e a leitura espera a IA');
    else if(!d.lido)obs.push(d.motivo?d.motivo.replace(/\.$/,'').replace(/^./,c=>c.toLowerCase()):'não consegui ler');
    else{
      if(!d.rotulo)obs.push('não reconheci que documento é');
      if(d.cortado)obs.push('é muito longo e o final não foi lido');
      const f=paginasQueFaltam(t,d.paginas);if(f)obs.push('parece faltar folha: vai até a '+f.ate+' de '+f.total);
      if(d.imagem&&!d.conferido)obs.push('foi lido de imagem, confira os números com o original');
      const n=T.numeros(t);if(n.invalidos.length&&!n.validos.length)obs.push('traz número de processo com dígito errado ('+n.invalidos[0]+')');
      for(const x of n.validos.slice(0,12)){const p=lista(carteira).find(c=>hasCnj(c,x));if(p&&p!==proprio){const k=String(p.id);if(!achados.has(k))achados.set(k,{id:k,nome:nomeCaso(p),numero:formatCnj(x),em:[]});if(!achados.get(k).em.includes(d.nome))achados.get(k).em.push(d.nome)}}
      if(proprio&&n.validos.length&&!n.validos.some(x=>hasCnj(proprio,x)))alheios.add(d.nome);
      // Prazo só interessa em ato do processo; em contrato, "30 dias" é outra coisa.
      if(['judicial'].includes(T.TIPOS[d.tipo_documento]?.grupo)){
        const h=T.horasDoTexto(t)[0],p=T.prazosDoTexto(t)[0];
        if(h)obs.push('tem prazo em horas: "'+h.trecho+'"');else if(p)obs.push('fala em prazo de '+p.dias+' dias, que não contei');
      }
    }
    documentos.push({sha:d.sha,nome:d.nome,oque:d.lido?maius(d.rotulo||'')||null:null,paginas:d.paginas||null,ok:!!d.lido&&!obs.length,obs});
  }
  if(alheios.size)avisos.push([...alheios].slice(0,3).join(', ')+(alheios.size>1?' citam':' cita')+' outro processo, e não o que você escolheu.');
  const cliente=String(pedido.cliente||'').trim();
  if(!pedido.processo_id&&cliente.split(/\s+/).length>1&&lidos.length&&!lidos.some(d=>temNome(textos.get(d.sha)||'',cliente)))avisos.push('O nome '+cliente+' não aparece em nenhum documento lido. Confira se são desta pessoa.');
  const contratos=lidos.filter(d=>lista(d.atende).includes('contrato'));if(contratos.length>1)avisos.push('São '+contratos.length+' contratos. A conta sai separada, um por um.');
  const sugeridos=pedido.processo_id?[]:[...achados.values()].sort((a,b)=>b.em.length-a.em.length).slice(0,3);
  return{total:docs.length,lidos:lidos.length,documentos,avisos,processos:sugeridos,em:new Date().toISOString()};
}
const semProblema=v=>!!v&&!v.avisos.length&&v.documentos.every(d=>d.ok);
// Para a conversa e para a IA: um documento por linha, e depois o que não bateu.
function linhas(v,{limite=12}={}){
  const l=v.documentos.slice(0,limite).map(d=>'- '+d.nome+': '+[d.oque||(d.ok?'lido':null),d.paginas?d.paginas+(d.paginas===1?' página':' páginas'):null,...d.obs].filter(Boolean).join(', ')+'.');
  if(v.documentos.length>limite)l.push('- E mais '+(v.documentos.length-limite)+'.');return l;
}
const emTexto=v=>['VARREDURA DOS DOCUMENTOS, FEITA PELO PROGRAMA',...linhas(v,{limite:60}),...v.avisos.map(a=>'- Atenção: '+a)].join('\n');
module.exports={varrer,linhas,emTexto,semProblema,paginasQueFaltam,temNome};
