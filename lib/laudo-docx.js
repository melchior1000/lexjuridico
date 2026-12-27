'use strict';
// =====================================================================
// LAUDO E PARECER EM WORD, NO PADRÃO DO ESCRITÓRIO
// ---------------------------------------------------------------------
// Capa de página inteira (azul ou verde), ficha do caso, capítulos em algarismos romanos com subtítulo e §,
// tabelas com cabeçalho claro e linha TOTAL, corpo Arial 11 justificado e rodapé com o caso e a página.
// Recebe o texto da entrega (Markdown simples ou títulos em maiúsculas) e devolve o .docx. Sem IA.
// Os metadados levam só o título: nenhum nome de quem redigiu.
// =====================================================================
const {zip,xml}=require('./documentos-cliente');
const CORES=Object.freeze({
  azul:{nome:'Azul',fundo:'0B2545',filete:'FFFFFF',rotulo:'C9D6EA',clara:'D9E2F3',zebra:'F4F7FB',caixa:'EEF3FA'},
  verde:{nome:'Verde',fundo:'0F3D2E',filete:'C9A24B',rotulo:'E3CB8F',clara:'DCE8E1',zebra:'F4F8F6',caixa:'EEF5F1'}
});
const CAPAS=['azul','verde','sem'];
const PAGINA={w:11906,h:16838},LARGURA=9072;
const lista=v=>Array.isArray(v)?v:[];
const plano=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const romano=n=>{let r='';for(const [v,s] of [[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']])while(n>=v){r+=s;n-=v}return r};

// ---- XML do Word (a ordem dos elementos é a do padrão: fora dela o Word acusa arquivo danificado) ----
const rpr=({fonte='Arial',tam=22,b,i,caps,cor,esp,alto}={})=>'<w:rPr><w:rFonts w:ascii="'+fonte+'" w:hAnsi="'+fonte+'" w:cs="'+fonte+'"/>'+(b?'<w:b/>':'')+(i?'<w:i/>':'')+(caps?'<w:caps/>':'')+(cor?'<w:color w:val="'+cor+'"/>':'')+(esp?'<w:spacing w:val="'+esp+'"/>':'')+'<w:sz w:val="'+tam+'"/><w:szCs w:val="'+tam+'"/>'+(alto?'<w:vertAlign w:val="superscript"/>':'')+'</w:rPr>';
// Potência escrita com ^ sai como expoente: (1 + i)^-n.
const run=(t,o)=>String(t).split(/\^(\([^()]{1,20}\)|[-−–]?[\w,]{1,8})/).map((x,i)=>i%2?{x:x.replace(/^\(|\)$/g,''),a:true}:{x}).filter((q,i)=>q.x||!i).map(q=>'<w:r>'+rpr(q.a?{...o,alto:true}:o)+'<w:t xml:space="preserve">'+xml(q.x)+'</w:t></w:r>').join('');
// **negrito** e *itálico*; asterisco solto (conta) fica como está.
function trechos(texto,o={}){
  const s=String(texto).replace(/`([^`]+)`/g,'$1').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g,'$1 ($2)');let out='',fim=0;
  for(const m of s.matchAll(/\*\*(?=\S)(.+?)(?<=\S)\*\*|(?<![\w*])\*(?=[^\s*])([^*]+?)(?<=[^\s*])\*(?![\w*])/g)){if(m.index>fim)out+=run(s.slice(fim,m.index),o);out+=run(m[1]??m[2],m[1]!==undefined?{...o,b:true}:{...o,i:true});fim=m.index+m[0].length}
  if(fim<s.length||!s)out+=run(s.slice(fim)||' ',o);return out;
}
function p(dentro,{junto,linhas,borda='',fundo,antes=0,depois=0,entre=240,exato,esq=0,dir=0,primeira=0,recuo=0,jc='both',nivel}={}){
  return'<w:p><w:pPr>'+(junto?'<w:keepNext/>':'')+(linhas?'<w:keepLines/>':'')+(borda?'<w:pBdr>'+borda+'</w:pBdr>':'')+(fundo?'<w:shd w:val="clear" w:color="auto" w:fill="'+fundo+'"/>':'')
    +'<w:spacing w:before="'+antes+'" w:after="'+depois+'" w:line="'+entre+'" w:lineRule="'+(exato?'exact':'auto')+'"/>'+(esq||dir||primeira||recuo?'<w:ind w:left="'+esq+'" w:right="'+dir+'"'+(recuo?' w:hanging="'+recuo+'"':primeira?' w:firstLine="'+primeira+'"':'')+'/>':'')
    +'<w:jc w:val="'+jc+'"/>'+(nivel!=null?'<w:outlineLvl w:val="'+nivel+'"/>':'')+'</w:pPr>'+dentro+'</w:p>';
}
const borda=(lado,cor,sz=8,esp=1)=>'<w:'+lado+' w:val="single" w:sz="'+sz+'" w:space="'+esp+'" w:color="'+cor+'"/>';
const celula=(dentro,{w,span,fundo,bordas='',margem,v='center'}={})=>'<w:tc><w:tcPr><w:tcW w:w="'+w+'" w:type="dxa"/>'+(span?'<w:gridSpan w:val="'+span+'"/>':'')+(bordas?'<w:tcBorders>'+bordas+'</w:tcBorders>':'')+(fundo?'<w:shd w:val="clear" w:color="auto" w:fill="'+fundo+'"/>':'')
  +(margem?'<w:tcMar><w:top w:w="'+margem[0]+'" w:type="dxa"/><w:left w:w="'+margem[1]+'" w:type="dxa"/><w:bottom w:w="'+margem[2]+'" w:type="dxa"/><w:right w:w="'+margem[3]+'" w:type="dxa"/></w:tcMar>':'')+'<w:vAlign w:val="'+v+'"/></w:tcPr>'+dentro+'</w:tc>';
const quadro=(linhas,larguras,{bordas='nil',cor='D9D9D9'}={})=>'<w:tbl><w:tblPr><w:tblW w:w="'+larguras.reduce((a,b)=>a+b,0)+'" w:type="dxa"/><w:tblInd w:w="0" w:type="dxa"/><w:tblBorders>'+['top','left','bottom','right','insideH','insideV'].map(x=>'<w:'+x+' w:val="'+bordas+'" w:sz="4" w:space="0" w:color="'+cor+'"/>').join('')+'</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>'+larguras.map(w=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>'+linhas.join('')+'</w:tbl>';

// ---- Capa: uma tabela do tamanho da folha, que abre igual no Word, no celular e no LibreOffice ----
function capa({titulo,subtitulo,rotulo,ficha,rodape},C){
  const m=1500,util=PAGINA.w-2*m,alt=PAGINA.h-30,verde=C.nome==='Verde',t=String(titulo||'Laudo pericial').slice(0,140),tam=t.length>70?40:t.length>42?48:56;
  const letra=tam/2*.54+2.5,maxima=util/20/letra;let nl=1,cabe=0;for(const w of t.split(/\s+/)){if(cabe&&cabe+1+w.length>maxima){nl++;cabe=w.length}else cabe+=(cabe?1:0)+w.length}
  const alturaT=nl*Math.round(tam*10*1.2*1.25);
  const campos=lista(ficha).filter(([,v])=>String(v||'').trim()).slice(0,7).map(([k,v])=>{const x=String(v).replace(/\s+/g,' ').trim(),c=x.length>186?x.slice(0,183).replace(/\s+\S*$/,'')+'…':x;return{k,v:c,h:110+290*Math.ceil(c.length/66)}});
  const usado=campos.reduce((n,c)=>n+c.h,0),filete=(antes,depois)=>p('',{borda:borda('bottom',C.filete,verde?12:8),antes,depois,entre:60,exato:true,esq:2400,dir:2400,jc:'center'});
  // Alturas em vigésimos de ponto: o título fica um pouco acima do meio e a ficha encosta no pé.
  const topo=1300,vao=Math.max(1200,6300-Math.round(alturaT/2)-topo),pe=1100,ate=topo+300+vao+60+420+alturaT+300+(subtitulo?420:0),antesFicha=Math.max(500,alt-ate-usado-pe-1100);
  const dentro=p(run(rotulo||' ',{fonte:'Cambria',tam:20,caps:true,cor:C.rotulo,esp:60}),{jc:'center',antes:topo})+filete(vao,420)
    +p(run(t,{fonte:'Cambria',tam,caps:true,cor:'FFFFFF',esp:50}),{jc:'center',entre:300})+filete(240,300)
    +(subtitulo?p(run(subtitulo,{fonte:'Cambria',tam:26,i:true,cor:verde?C.rotulo:'FFFFFF'}),{jc:'center',entre:300}):'')
    +campos.map((c,i)=>p(run(c.k,{fonte:'Cambria',tam:17,caps:true,cor:C.rotulo,esp:30})+'<w:r><w:tab/></w:r>'+run(c.v,{fonte:'Cambria',tam:21,cor:'FFFFFF'}),{jc:'left',antes:i?0:antesFicha,depois:110,entre:264,esq:2100,recuo:2100})).join('')
    +p(run(rodape||' ',{fonte:'Cambria',tam:19,i:true,cor:C.rotulo}),{jc:'center',antes:campos.length?700:antesFicha});
  return quadro(['<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="'+alt+'" w:hRule="exact"/></w:trPr>'+celula(dentro,{w:PAGINA.w,fundo:C.fundo,v:'top',margem:[0,m,0,m]})+'</w:tr>'],[PAGINA.w])
    +'<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="'+C.fundo+'"/><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="'+PAGINA.w+'" w:h="'+PAGINA.h+'"/><w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:pPr></w:p>';
}

// ---- Leitura do texto da entrega ----
const LETRA=/\p{L}/gu;
const maiuscula=t=>{const l=(t.match(LETRA)||[]);return l.length>=5&&t===t.toLocaleUpperCase('pt-BR')&&t.length<=110&&!/R\$|\d{4,}/.test(t)&&!/[.;,]$/.test(t)};
const semMarca=t=>t.replace(/^\s{0,3}#{1,6}\s*/,'').replace(/^\*\*(.+?)\*\*:?$/,'$1').trim();
const semNumero=t=>t.replace(/^cap[íi]tulo\s+(?:[ivxlc]+|\d+)\s*[-–—:.)]?\s*/i,'').replace(/^(?:[IVXLC]{1,7}\s*[.)–—-]+\s*|[IVXLC]{1,7}\s+(?=\p{Lu}{2})|\d{1,2}\s*[.)–—-]+\s+)/u,'').replace(/[:\s]+$/,'');
const numerada=t=>/^\s*\d{1,3}[.)]\s+\S/.test(t);
function blocos(texto){
  const L=String(texto||'').replace(/\r/g,'').split('\n'),out=[],md=L.map(x=>/^\s{0,3}(#{1,6})\s+\S/.exec(x)?.[1].length).filter(Boolean);
  // Um único # no topo é o título do documento; o nível seguinte é o capítulo.
  const primeiro=L.findIndex(x=>x.trim()),soTitulo=md.length>1&&/^\s{0,3}#\s/.test(L[primeiro]||'')&&md.filter(n=>n===1).length===1,nv=soTitulo?md.slice(1):md,base=nv.length?Math.min(...(nv.some((x,_,l)=>l.filter(y=>y===x).length>1)?nv.filter((x,_,l)=>l.filter(y=>y===x).length>1):nv)):0;
  const viz=(i,d)=>{for(let k=i+d;k>=0&&k<L.length;k+=d)if(L[k].trim())return L[k];return''};
  let caixa=null;
  for(let i=0;i<L.length;i++){
    const cru=L[i],t=cru.trim();
    if(/^```/.test(t)){if(caixa){out.push({k:'caixa',linhas:caixa});caixa=null}else caixa=[];continue}
    if(caixa){if(t)caixa.push(t);continue}
    if(!t||/^([-*_])\1{2,}$/.test(t.replace(/\s/g,'')))continue;
    if(/^\|.*\|$/.test(t)){const linhas=[];for(;i<L.length&&/^\|.*\|$/.test(L[i].trim());i++)linhas.push(L[i].trim().slice(1,-1).split('|').map(c=>c.trim()));i--;out.push({k:'tabela',linhas:linhas.filter(r=>!r.every(c=>/^:?-{2,}:?$/.test(c)))});continue}
    if(/^>/.test(t)){const linhas=[];for(;i<L.length&&/^\s*>/.test(L[i]);i++){const v=L[i].trim().replace(/^>\s?/,'');if(v)linhas.push(v)}i--;out.push({k:'caixa',linhas});continue}
    const h=/^(#{1,6})\s+/.exec(t)?.[1].length,limpo=semMarca(t);
    if(h){if(i===primeiro&&soTitulo)out.push({k:'titulo',t:limpo});else out.push(h<=base?{k:'capitulo',t:semNumero(limpo)}:{k:'sub',t:limpo});continue}
    if(maiuscula(limpo.replace(/:$/,''))){
      if(i===primeiro&&/^(?:laudo|parecer|memorial|an[aá]lise tribut|minuta|per[ií]cia)/i.test(limpo))out.push({k:'titulo',t:limpo});
      else out.push(md.length?{k:'sub',t:limpo}:{k:'capitulo',t:semNumero(limpo)});continue}
    if(!md.length&&/^[IVXLC]{1,7}\s*[.)–—-]\s*\p{Lu}/u.test(limpo)&&limpo.length<=90&&!/[.;,]$/.test(limpo)){out.push({k:'capitulo',t:semNumero(limpo)});continue}
    if(!md.length&&/^\d{1,2}[.)]\s+\p{Lu}/u.test(limpo)&&limpo.length<=60&&!/[.;,:!?]$/.test(limpo)&&!numerada(viz(i,1))&&!numerada(viz(i,-1))){out.push({k:'capitulo',t:semNumero(limpo)});continue}
    if(/^\d{1,2}\.\d{1,2}\.?\s+\S/.test(limpo)&&limpo.length<=90&&!/[.;,]$/.test(limpo)||/^\*\*[^*]+\*\*:?$/.test(t)&&t.length<=100){out.push({k:'sub',t:limpo});continue}
    const m=/^(\s*)(?:([-*•–])|(\d{1,3}[.)]|[a-z]\)))\s+(.*)$/.exec(cru);
    if(m){out.push({k:'item',marca:m[3]||'•',t:m[4],nivel:Math.min(2,Math.floor(m[1].length/2))});continue}
    const ant=out[out.length-1];if(ant?.k==='capitulo'&&!ant.sub&&/^(\*|_)(?![*_\s]).+\1$/.test(t)&&t.length<=160&&!t.startsWith('**')){ant.sub=t.slice(1,-1);continue}
    out.push({k:'texto',t});
  }
  if(caixa?.length)out.push({k:'caixa',linhas:caixa});return out;
}
// O que cada capítulo do padrão faz, quando a entrega não trouxe subtítulo.
const FUNCAO=[[/resumo executivo|sintese/,'O que se pergunta e o que os documentos respondem'],[/^objeto|^quesitos?$/,'O que se pergunta e até onde vai o exame'],[/documentos (?:analisados|recebidos|examinados|citados)/,'O material que sustenta cada afirmação'],[/^metodologia/,'Como o exame foi feito e com quais critérios'],[/analise tecnica|desenvolvimento/,'O exame dos documentos, ponto a ponto'],[/memorial? de calculo|memoria de calculo/,'Fontes, critérios, metodologia e prova de consistência'],[/respostas? aos quesitos/,'Resposta direta a cada pergunta'],[/^conclus/,'O que se afirma, o que apenas se indica e o que não se sabe'],[/^anexos?/,'O que acompanha este documento']];
const funcaoDe=t=>FUNCAO.find(([r])=>r.test(plano(t)))?.[1]||null;

function tabela(linhas,C){
  if(!linhas.length)return'';const n=Math.max(...linhas.map(r=>r.length)),R=linhas.map(r=>Array.from({length:n},(_,i)=>r[i]||'')),nu=v=>v.replace(/\*\*/g,'').trim(),numero=v=>!nu(v)||/^[-–(+]?\s*(?:R\$\s*)?[-–]?\d[\d.,]*\s*(?:%|a\.[ma]\.|% a\.[ma]\.)?\)?$|^[-–]$/.test(nu(v));
  const direita=R[0].map((_,i)=>i>0&&R.length>1&&R.slice(1).every(r=>numero(r[i]))),peso=R[0].map((_,i)=>Math.min(46,Math.max(7,...R.map(r=>Math.max(nu(r[i]).length*.62,...nu(r[i]).split(/\s+/).map(w=>w.length)))))),soma=peso.reduce((a,b)=>a+b,0);
  const w=peso.map(x=>Math.floor(LARGURA*x/soma));w[n-1]+=LARGURA-w.reduce((a,b)=>a+b,0);const tam=n>7?15:n>5?17:19;
  return quadro(R.map((r,k)=>{
    const total=k>0&&/^(?:sub)?total\b/i.test(nu(r.find(c=>nu(c))||'')),fundo=k===0?C.clara:total?C.fundo:k%2?'FFFFFF':C.zebra;
    return'<w:tr><w:trPr><w:cantSplit/>'+(k===0?'<w:tblHeader/>':'')+'</w:trPr>'+r.map((c,i)=>celula(p(trechos(k===0||total?nu(c):c,{tam,b:k===0||total,cor:total?'FFFFFF':k===0?C.fundo:'000000'}),{jc:direita[i]?'right':'left',entre:264}),{w:w[i],fundo,margem:[70,100,70,100]})).join('')+'</w:tr>';
  }),w,{bordas:'single'})+p('',{entre:200,exato:true});
}
const caixa=(linhas,C)=>quadro(['<w:tr><w:trPr><w:cantSplit/></w:trPr>'+celula(linhas.map(l=>p(trechos(l,{tam:21}),{entre:300,depois:60})).join('')||p(''),{w:LARGURA-60,fundo:C.caixa,bordas:'<w:left w:val="single" w:sz="36" w:space="0" w:color="'+C.fundo+'"/>',margem:[120,220,60,220]})+'</w:tr>'],[LARGURA-60])+p('',{entre:200,exato:true});
function corpo(texto,C){
  let n=0;return blocos(texto).map(b=>{
    if(b.k==='titulo')return p(run(b.t,{fonte:'Cambria',tam:30,b:true,cor:C.fundo}),{jc:'center',depois:320,entre:288});
    if(b.k==='capitulo'){n++;const s=b.sub||funcaoDe(b.t);return p(run('Capítulo '+romano(n),{fonte:'Cambria',tam:18,caps:true,cor:C.fundo,esp:60}),{jc:'center',antes:n===1?0:420,depois:60,junto:true})
      +p(run(b.t.replace(/\*\*/g,''),{fonte:'Cambria',tam:30,b:true,caps:true,cor:C.fundo}),{jc:'center',depois:40,junto:true,nivel:0})+(s?p(run(s,{fonte:'Cambria',tam:22,i:true,cor:'595959'}),{jc:'center',depois:40,junto:true}):'')+p(run('§',{fonte:'Cambria',tam:26,cor:C.nome==='Verde'?'A9802B':C.fundo}),{jc:'center',depois:200,junto:true})}
    if(b.k==='sub')return p(run(b.t.replace(/\*\*/g,''),{fonte:'Cambria',tam:25,b:true,cor:C.fundo}),{jc:'left',antes:220,depois:100,junto:true,nivel:1});
    if(b.k==='tabela')return tabela(b.linhas,C);
    if(b.k==='caixa')return caixa(b.linhas,C);
    if(b.k==='item'){const e=567+b.nivel*400;return p(run(b.marca,{cor:C.fundo,b:true})+'<w:r><w:tab/></w:r>'+trechos(b.t),{esq:e,recuo:b.marca.length>2?454:340,entre:324,depois:80})}
    return p(trechos(b.t),{primeira:709,entre:336,depois:120});
  }).join('');
}

const CABECA='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',NS='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
// cor: azul ou verde. faixa: aviso no alto das páginas enquanto é minuta. assinatura: linhas do fecho.
function gerar({titulo,subtitulo='',rotulo='',ficha=[],rodapeCapa='',texto='',cor='azul',faixa='',rodape='',assinatura=[]}={}){
  const C=CORES[cor]||CORES.azul,pe=[rodape||titulo].join('').slice(0,110);
  const fecho=assinatura.length?p('',{antes:500,junto:true})+assinatura.map((s,i)=>p(run(s,{tam:21,b:i===0}),{jc:'center',esq:1900,dir:1900,entre:276,junto:i<assinatura.length-1,linhas:true,borda:i===0?borda('top','000000',6,6):''})).join(''):'';
  const doc=CABECA+'<w:document '+NS+'><w:body>'+capa({titulo,subtitulo,rotulo,ficha,rodape:rodapeCapa},C)+corpo(texto,C)+fecho+'<w:sectPr>'+(faixa?'<w:headerReference w:type="default" r:id="rId2"/>':'')+'<w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="'+PAGINA.w+'" w:h="'+PAGINA.h+'"/><w:pgMar w:top="1701" w:right="1134" w:bottom="1247" w:left="1700" w:header="680" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>';
  const campo=t=>'<w:r>'+rpr({tam:16,cor:'595959'})+t+'</w:r>',num=campo('<w:fldChar w:fldCharType="begin"/>')+campo('<w:instrText xml:space="preserve"> PAGE </w:instrText>')+campo('<w:fldChar w:fldCharType="separate"/>')+campo('<w:t>2</w:t>')+campo('<w:fldChar w:fldCharType="end"/>');
  const tipos='application/vnd.openxmlformats-officedocument.wordprocessingml.';
  return zip([
    ['[Content_Types].xml',CABECA+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="'+tipos+'document.main+xml"/><Override PartName="/word/styles.xml" ContentType="'+tipos+'styles+xml"/>'+(faixa?'<Override PartName="/word/header1.xml" ContentType="'+tipos+'header+xml"/>':'')+'<Override PartName="/word/footer1.xml" ContentType="'+tipos+'footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>'],
    ['_rels/.rels',CABECA+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+REL+'officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>'],
    ['docProps/core.xml',CABECA+'<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>'+xml(titulo||'')+'</dc:title></cp:coreProperties>'],
    ['word/document.xml',doc],
    ['word/_rels/document.xml.rels',CABECA+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+REL+'styles" Target="styles.xml"/>'+(faixa?'<Relationship Id="rId2" Type="'+REL+'header" Target="header1.xml"/>':'')+'<Relationship Id="rId3" Type="'+REL+'footer" Target="footer1.xml"/></Relationships>'],
    ['word/styles.xml',CABECA+'<w:styles '+NS+'><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>'],
    ...(faixa?[['word/header1.xml',CABECA+'<w:hdr '+NS+'>'+p(run(faixa,{tam:15,b:true,cor:C.fundo,esp:20}),{jc:'center',fundo:C.clara,entre:240,borda:borda('top',C.clara,24,0)+borda('bottom',C.clara,24,0)})+'</w:hdr>']]:[]),
    ['word/footer1.xml',CABECA+'<w:ftr '+NS+'>'+p(run(pe+'  |  ',{tam:16,cor:'595959'})+num,{jc:'center',borda:borda('top',C.fundo,6,6)})+'</w:ftr>']
  ]);
}

// ---- Da tarefa ao arquivo ----
const PADRAO={pericia:{titulo:'Laudo Pericial Contábil',sub:'Exame técnico dos documentos juntados'},pericia_bancaria:{titulo:'Laudo Pericial Contábil',sub:'Perícia em contrato bancário'},tributaria:{titulo:'Parecer Tributário',sub:'Exame do débito e do parcelamento'}};
const capaDe=(tipoTarefa,pedido)=>CAPAS.includes(pedido?.capa)?pedido.capa:['pericia','tributaria'].includes(tipoTarefa)?'azul':'sem';
function tituloDe(tipoTarefa,pedido){
  if(pedido?.capa_titulo)return pedido.capa_titulo;const i=plano(pedido?.instrucao);
  if(tipoTarefa==='pericia'&&/\bparecer\b/.test(i)&&!/\blaudo\b/.test(i))return'Parecer Técnico';
  return PADRAO[tipoTarefa]?.titulo||'Parecer';
}
const mesDe=d=>new Date(d||Date.now()).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo',month:'long',year:'numeric'});
const arquivo=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_|_$/g,'').slice(0,90)+'.docx';
const unicos=l=>[...new Set(l.filter(Boolean))];
function ficha(pedido,processo){const mat=unicos(lista(pedido?.docs).filter(d=>d.lido).map(d=>d.rotulo||d.nome));
  return[['Interessado',pedido?.cliente||pedido?.processo_nome||processo?.nome],['Processo',pedido?.processo_numero||processo?.numero],['Documentos',mat.join('; ')]]}
// Os códigos D1, D2 e C9 citados no texto ganham nome no fim do documento.
function citados(texto,fontes){
  const ids=new Set(String(texto).match(/\b[DAC]\d{1,3}\b/g)||[]),l=lista(fontes).filter(f=>ids.has(f.id));if(!l.length)return'';
  return'\n\n**Documentos citados pelo código**\n\n| Código | Documento |\n|---|---|\n'+l.map(f=>'| '+f.id+' | '+(f.id==='C9'?'Levantamento e contas feitos sobre os documentos acima':String(f.origem||'').replace(/\|/g,'/'))+' |').join('\n');
}
const nomeDoCaso=p=>p?.cliente||p?.processo_nome||'';
const nomeArquivo=(tipoTarefa,pedido)=>capaDe(tipoTarefa,pedido)==='sem'?null:arquivo([tituloDe(tipoTarefa,pedido),nomeDoCaso(pedido)].filter(Boolean).join(' '));
function daTarefa(task,{pedido=null,escritorio=null}={}){
  const cor=capaDe(task.tipo,pedido);if(cor==='sem')return null;
  const titulo=tituloDe(task.tipo,pedido),pronto=task.status==='concluida',nome=nomeDoCaso(pedido)||(pedido?'':task.processo_nome)||'',tec=task.tipo==='pericia';
  const casa=/^(?:sistema lex|lex)?$/i.test(String(escritorio?.nome||'').trim())?'':escritorio.nome,quando=mesDe(task.revisado_em||task.atualizada_em),fim=String(task.resultado||'').slice(-700);
  const sub=pedido?.capa_titulo&&pedido.tipo==='outro'?'':PADRAO[pedido?.tipo==='pericia_bancaria'&&tec?'pericia_bancaria':task.tipo]?.sub||'';
  const assinatura=/respons[áa]vel t[ée]cnico|\bCRC\b|OAB\/|assinatura/i.test(fim)?[]:tec?['Responsável técnico','Nome e registro profissional']:[escritorio?.responsavel||'Advogado responsável',escritorio?.registro||'Nome e OAB'];
  return{buffer:gerar({cor,titulo,subtitulo:sub,rotulo:casa||(tec?'Prova técnica':'Consultoria tributária'),ficha:ficha(pedido,{nome:task.processo_nome,numero:task.processo_numero}),rodapeCapa:(pronto?'':'Minuta, ')+quando,
    texto:task.resultado+citados(task.resultado,task.fontes),faixa:pronto?'':'MINUTA PARA CONFERÊNCIA E ASSINATURA DO '+(tec?'RESPONSÁVEL TÉCNICO':'ADVOGADO RESPONSÁVEL'),rodape:[titulo,nome].filter(Boolean).join(' — '),assinatura}),nome:arquivo([titulo,nome].filter(Boolean).join(' '))};
}
// O mesmo caminho para a tela, o Telegram e o WhatsApp: com capa quando é laudo ou parecer, peça comum quando não é.
async function documentoDaTarefa(task,{pedidos=null,escritorio=null,simples}={}){
  const pedido=task.pedido_id&&pedidos?.registro?await pedidos.registro(task.pedido_id).catch(()=>null):null,casa=typeof escritorio==='function'?await Promise.resolve(escritorio()).catch(()=>null):escritorio;
  return daTarefa(task,{pedido,escritorio:casa})||{buffer:await simples(task.processo_nome||task.tipo,task.resultado,'Minuta para revisão'),nome:'LEX_'+task.tipo+'_'+String(task.id).slice(0,8)+'.docx'};
}
// Levantamento sem IA em Word, com a mesma capa. Diz na capa e no alto das páginas que não é o laudo.
function doLevantamento(l,pedido,escritorio){
  const cel=v=>String(v??'').replace(/\s+/g,' ').replace(/\|/g,'/').trim()||'—',s=['# Documentos recebidos','','| Documento do trabalho | Situação |','|---|---|',...l.lista.map(d=>'| '+cel(d.nome)+' | '+(d.tem?'Recebido':d.dispensado?'Não disponível':'Falta')+' |')];
  if(!l.lista.length)s.splice(2,s.length,'| Arquivo |','|---|',...l.documentos.map(d=>'| '+cel(d.nome)+' |'));
  s.push('','# O que está escrito nos documentos','*Transcrição dos dados, com o trecho de onde saíram*');
  for(const d of l.documentos){s.push('','## '+d.nome+(d.rotulo?' ('+d.rotulo+')':''));if(d.imagem)s.push('','> Lido de imagem: confira os números com o original.');
    if(d.achados.length)s.push('','| Dado | Valor | Trecho do documento |','|---|---|---|',...d.achados.map(a=>'| '+cel(a.rotulo)+' | '+cel(a.valor)+' | '+cel(a.trecho)+' |'));else s.push('','Nenhum número do tipo procurado neste documento.');for(const a of d.avisos)s.push('','> '+a)}
  if(l.contas){s.push('','# Memorial de cálculo');for(const d of l.documentos)for(const c of d.contas)s.push('','## '+c.titulo,'','> '+c.resultado,'','| Memorial | '+cel(d.nome)+' |','|---|---|','| Fontes | '+cel(c.memorial.fontes.join('; '))+' |','| Critérios | '+cel(c.memorial.criterios)+' |','| Metodologia | '+cel(c.memorial.metodologia)+' |','| Prova de consistência | '+cel(c.memorial.consistencia)+' |')}
  s.push('','# Limites deste levantamento','*O que este documento afirma e o que ele não afirma*','','Este levantamento reúne o que está escrito nos documentos e faz as contas que eles permitem. Não é o laudo, não aponta abusividade e não substitui a análise do responsável.');
  const cor=pedido?.capa==='verde'?'verde':'azul',nome=nomeDoCaso(pedido),casa=/^(?:sistema lex|lex)?$/i.test(String(escritorio?.nome||'').trim())?'':escritorio.nome;
  return{buffer:gerar({cor,titulo:'Levantamento de Documentos',subtitulo:l.trabalho,rotulo:casa||l.trabalho,ficha:ficha(pedido),rodapeCapa:'Levantamento preliminar, '+mesDe(),texto:s.join('\n'),faixa:'LEVANTAMENTO PRELIMINAR · NÃO É O LAUDO',rodape:['Levantamento de documentos',nome].filter(Boolean).join(' — ')}),nome:arquivo(['Levantamento',nome].filter(Boolean).join(' '))};
}
module.exports={CORES,CAPAS,PADRAO,gerar,blocos,capaDe,tituloDe,nomeArquivo,daTarefa,documentoDaTarefa,doLevantamento};
