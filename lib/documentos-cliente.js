'use strict';
// Procuração e declaração de hipossuficiência por modelo fixo, preenchidas com a ficha. Sem IA e sem custo.
// Dado que a ficha não tem sai em branco no papel e é dito na conversa; nunca é inventado.
// Base conferida no texto do CPC (Lei 13.105/2015): art. 105 (poderes especiais em cláusula específica;
// nome, OAB e endereço completo do advogado, § 2º; sociedade de advogados, § 3º), arts. 98 e 99 (gratuidade;
// a presunção do § 3º é só da pessoa natural) e art. 100, parágrafo único (multa de até dez vezes por má-fé).
const Q=require('./qualificacao');
const VAZIO='______________________';
const TIPOS={procuracao:{nome:'procuração',titulo:'PROCURAÇÃO',arquivo:'procuracao'},hipossuficiencia:{nome:'declaração de hipossuficiência',titulo:'DECLARAÇÃO DE HIPOSSUFICIÊNCIA',arquivo:'declaracao_de_hipossuficiencia'}};
const limpo=v=>String(v??'').replace(/\*\*/g,'').replace(/\s+/g,' ').trim();
// Ficha só com "Fulano x Beltrano" não diz de que lado está o nosso cliente: aí falta o nome, não se escolhe.
const lados=p=>String(p.nome||'').split(/\s+x\s+/i).map(limpo).filter(Boolean),igual=(a,b)=>!!a&&a.toLowerCase()===String(b||'').toLowerCase();
const nomeDe=p=>limpo(p.nome_completo||p.razao_social||p.cliente||(lados(p).length===1?lados(p)[0]:''));
// Só concorda o gênero quando a própria ficha o mostra ("casada", "viúvo"). Nome não prova gênero.
function genero(p){const t=limpo(p.estado_civil)+' '+limpo(p.nacionalidade);return/(?:solteir|casad|divorciad|vi[uú]v|separad|brasileir)a\b/i.test(t)?'a':/(?:solteir|casad|divorciad|vi[uú]v|separad|brasileir)o(?!\()\b/i.test(t)?'o':null}
const com=(raiz,g)=>g?raiz+g:raiz+'o(a)';
function nacionalidade(p,g){const n=limpo(p.nacionalidade);return n==='brasileiro(a)'&&g?'brasileir'+g:n||VAZIO}
// "domiciliada na Rua", "no Setor", "na Fazenda": a preposição acompanha o logradouro.
const NA=/^(?:rua|r\.|avenida|av\.?|travessa|tv\.?|pra[çc]a|p[çc]a\.?|alameda|al\.|rodovia|rod\.?|estrada|est\.|quadra|qd\.?|q\.|fazenda|faz\.?|ch[áa]cara|vila|viela|via|ladeira|marginal|col[ôo]nia|gleba|comunidade|esplanada|zona|superquadra)(?=\s|$)/i,NO=/^(?:setor|s[íi]tio|condom[íi]nio|cond\.|lote|loteamento|largo|beco|conjunto|conj\.?|residencial|bairro|assentamento|p\.?a\.?|povoado|parque|jardim|distrito|n[úu]cleo|ed\.|edif[íi]cio|km)(?=\s|$)/i;
const emNaNo=e=>NA.test(e)?'na':NO.test(e)?'no':'em';
function endereco(p){const e=limpo(p.endereco);if(!e)return VAZIO;const cep=limpo(p.cep);return e+(cep&&!e.replace(/\D/g,'').includes(cep.replace(/\D/g,''))?', CEP '+cep:'')}
function qualificacao(p){
  if(Q.ehPJ(p))return'**'+(nomeDe(p)||VAZIO)+'**, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº '+(limpo(p.cnpj)||VAZIO)+', com sede '+emNaNo(endereco(p))+' '+endereco(p)+', neste ato representada por '+(limpo(p.representante)||VAZIO);
  const g=genero(p),rg=limpo(p.rg),org=limpo(p.orgao_emissor);
  return'**'+(nomeDe(p)||VAZIO)+'**, '+[nacionalidade(p,g),limpo(p.estado_civil)||VAZIO,limpo(p.profissao)||VAZIO].join(', ')+', '+(g==='a'?'portadora':g==='o'?'portador':'portador(a)')+' do RG nº '+(rg?rg+(org?' '+org:''):VAZIO)+', '+com('inscrit',g)+' no CPF sob o nº '+(limpo(p.cpf)||VAZIO)+', residente e '+com('domiciliad',g)+' '+emNaNo(endereco(p))+' '+endereco(p);
}
// O advogado vem do escritório (Configurar > Dados do escritório). Sem nome salvo, vale o que o Diário oficial traz
// ao lado da OAB que o próprio escritório ligou.
function advogado(e={}){
  const reg=limpo(e.registro),uf=(reg.toUpperCase().match(/\b(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/)||[])[1],num=(reg.match(/\d[\d.]{2,8}/)||[])[0]?.replace(/\D/g,'');
  const oab=uf&&num?'OAB/'+uf+' sob o nº '+Number(num).toLocaleString('pt-BR'):null,end=limpo(e.endereco),rua=/\d/.test(end)||end.length>=25;
  const nome=limpo(e.responsavel).replace(/^dr(?:a|\(a\))?\.?\s+/i,'');
  return{nome,oab,endereco:end,falta:[...(nome?[]:['nome do advogado']),...(oab?[]:['OAB do advogado']),...(rua?[]:['endereço completo do escritório'])]};
}
const adverso=p=>limpo(p.adverso||(l=>l.length!==2?'':igual(l[0],nomeDe(p))?l[1]:igual(l[1],nomeDe(p))?l[0]:'')(lados(p))).replace(/\s*\(.*$/,'').slice(0,160);
const naoEhFalta=p=>({ok:false,motivo:'A empresa '+nomeDe(p)+' não usa esta declaração. A lei só presume verdadeira a de pessoa física (CPC, art. 99, § 3º); empresa precisa provar que não pode pagar (Súmula 481 do STJ), com balanço, extratos e dívidas.'});
function idade(p,now){const m=limpo(p.data_nascimento).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);if(!m)return null;const h=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(now).split('-').map(Number);let a=h[0]-m[3];if(h[1]<+m[2]||(h[1]===+m[2]&&h[2]<+m[1]))a--;return a}

function montar(tipo,p,{escritorio={},now=new Date()}={}){
  const def=TIPOS[tipo];if(!def)throw new Error('Não faço esse documento.');
  if(tipo==='hipossuficiencia'&&Q.ehPJ(p))return naoEhFalta(p);
  if(!nomeDe(p)||(nomeDe(p).split(' ').length<2&&!Q.ehPJ(p)))return{ok:false,sem_nome:true,motivo:'Falta o nome completo do cliente nesta ficha.'};
  const g=Q.ehPJ(p)?'a':genero(p),adv=advogado(escritorio),faltam=Q.faltam(p).map(x=>x.nome),avisos=[],l=[];
  if(!Q.ehPJ(p)&&p.rg&&!p.orgao_emissor)faltam.push('órgão do RG');
  const anos=idade(p,now);
  if(anos!==null&&anos<18)avisos.push('O cliente tem '+anos+' anos: '+(anos<16?'quem assina é o representante legal':'assina junto com o representante legal')+'. Este modelo é de cliente maior; ajuste antes de usar.');
  const assina=Q.ehPJ(p)?(limpo(p.representante)||VAZIO)+'\n'+nomeDe(p):nomeDe(p);
  if(tipo==='procuracao'){
    const contra=adverso(p),inss=/previdenc/i.test(p.area||'')||/\binss\b/i.test(contra);
    l.push('**OUTORGANTE:** '+qualificacao(p)+'.');
    l.push('**OUTORGADO(A):** **'+(adv.nome||VAZIO)+'**, advogado(a), inscrito(a) na '+(adv.oab||'OAB sob o nº '+VAZIO)+', com endereço profissional '+emNaNo(adv.endereco||'')+' '+(adv.falta.includes('endereço completo do escritório')?(adv.endereco?adv.endereco+', '+VAZIO:VAZIO+VAZIO):adv.endereco)+'.');
    l.push('**PODERES:** o(a) outorgante nomeia o(a) outorgado(a) seu(sua) procurador(a) e lhe confere os poderes da procuração geral para o foro, para atuar em qualquer juízo, instância ou tribunal, e os poderes para representá-lo(a) fora do processo, perante órgãos públicos federais, estaduais e municipais'+(inss?', inclusive o Instituto Nacional do Seguro Social (INSS)':'')+', cartórios, instituições financeiras e particulares, podendo requerer, juntar e retirar documentos, propor ações, apresentar defesas e recursos e acompanhar os processos até o final.');
    l.push('**PODERES ESPECIAIS (art. 105 do Código de Processo Civil):** transigir, desistir, renunciar ao direito sobre o qual se funda a ação, receber e dar quitação, firmar compromisso, assinar declaração de hipossuficiência econômica e substabelecer, com ou sem reserva de poderes.');
    if(contra)l.push('**FINALIDADE:** defender os interesses do(a) outorgante em face de '+contra+', na via administrativa e na judicial.');
  }else{
    l.push('Eu, '+qualificacao(p)+', **DECLARO**, para os fins do art. 5º, LXXIV, da Constituição Federal e dos arts. 98 e 99 do Código de Processo Civil, que não tenho recursos para pagar as custas, as despesas do processo e os honorários advocatícios sem prejuízo do meu sustento e do sustento da minha família, e por isso peço a gratuidade da justiça.');
    l.push('Declaro que as informações acima são verdadeiras e que sei que, se o benefício for revogado, terei de pagar as despesas que deixei de adiantar e, em caso de má-fé, multa de até dez vezes o valor delas (art. 100, parágrafo único, do Código de Processo Civil).');
  }
  if(g==='a'){const q=Q.ehPJ(p)?'la':'la';for(let i=0;i<l.length;i++)l[i]=l[i].replace(/representá-lo\(a\)/g,'representá-'+q).replace(/\bo\(a\) outorgante\b/g,'a outorgante').replace(/\bdo\(a\) outorgante\b/g,'da outorgante')}
  if(g==='o')for(let i=0;i<l.length;i++)l[i]=l[i].replace(/representá-lo\(a\)/g,'representá-lo').replace(/\bo\(a\) outorgante\b/g,'o outorgante').replace(/\bdo\(a\) outorgante\b/g,'do outorgante');
  return{ok:true,tipo,titulo:def.titulo,paragrafos:l,assina,faltam,falta_escritorio:tipo==='procuracao'?adv.falta:[],avisos,
    arquivo:(def.arquivo+'_'+nomeDe(p)).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_|_$/g,'').slice(0,80)+'.docx',
    texto:[def.titulo,...l.map(limpo),'Local e data: '+VAZIO,assina].join('\n\n')};
}

// ---- Word em A4, uma folha, pronto para imprimir e assinar ----
const xml=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
const trecho=(t,b,tam)=>'<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>'+(b?'<w:b/>':'')+'<w:sz w:val="'+tam+'"/><w:szCs w:val="'+tam+'"/></w:rPr><w:t xml:space="preserve">'+xml(t)+'</w:t></w:r>';
function par(texto,{centro=false,tam=22,antes=0,depois=160,negrito=false,linha=false,junto=false}={}){
  const runs=String(texto).split('**').map((t,i)=>t?trecho(t,negrito||i%2===1,tam):'').join('');
  return'<w:p><w:pPr>'+(junto?'<w:keepNext/><w:keepLines/>':'')+(linha?'<w:pBdr><w:top w:val="single" w:sz="6" w:space="6" w:color="000000"/></w:pBdr>':'')+'<w:spacing w:before="'+antes+'" w:after="'+depois+'" w:line="312" w:lineRule="auto"/>'+(linha?'<w:ind w:left="1700" w:right="1700"/>':'')+'<w:jc w:val="'+(centro?'center':'both')+'"/></w:pPr>'+runs+'</w:p>';
}
function docx(d){
  const nomes=String(d.assina).split('\n');
  const corpo=[par(d.titulo,{centro:true,tam:28,negrito:true,depois:360}),...d.paragrafos.map(x=>par(x)),par('Local e data: ________________________, ____ de __________________ de _______.',{antes:240,depois:900,junto:true}),
    ...nomes.map((n,i)=>par(n,{centro:true,linha:i===0,negrito:i===0,depois:0,junto:i<nomes.length-1}))].join('');
  const documento='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+corpo+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1134" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>';
  return zip([['[Content_Types].xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],['word/document.xml',documento]]);
}
let tabela=null;
let nativo; // a cópia de teste roda no navegador, sem zlib: aí vale a tabela
function crc(b){if(nativo===undefined)try{nativo=require('node:zlib').crc32||null}catch{nativo=null}if(nativo)return nativo(b)>>>0;tabela=tabela||Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;return c>>>0});let c=0xFFFFFFFF;for(const x of b)c=tabela[(c^x)&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0}
function zip(arquivos){
  const locais=[],centrais=[];let pos=0;
  for(const [nome,texto] of arquivos){
    const n=Buffer.from(nome),d=Buffer.from(texto),c=crc(d),l=Buffer.alloc(30),k=Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50,0);l.writeUInt16LE(20,4);l.writeUInt16LE(0x21,12);l.writeUInt32LE(c,14);l.writeUInt32LE(d.length,18);l.writeUInt32LE(d.length,22);l.writeUInt16LE(n.length,26);
    k.writeUInt32LE(0x02014b50,0);k.writeUInt16LE(20,4);k.writeUInt16LE(20,6);k.writeUInt16LE(0x21,14);k.writeUInt32LE(c,16);k.writeUInt32LE(d.length,20);k.writeUInt32LE(d.length,24);k.writeUInt16LE(n.length,28);k.writeUInt32LE(pos,42);
    locais.push(l,n,d);centrais.push(k,n);pos+=30+n.length+d.length;
  }
  const cd=Buffer.concat(centrais),f=Buffer.alloc(22);f.writeUInt32LE(0x06054b50,0);f.writeUInt16LE(arquivos.length,8);f.writeUInt16LE(arquivos.length,10);f.writeUInt32LE(cd.length,12);f.writeUInt32LE(pos,16);
  return Buffer.concat([...locais,cd,f]);
}
// Nome do advogado que o Diário oficial escreve ao lado da OAB ligada, quando o escritório ainda não salvou o dele.
async function nomePelaOab(sbReq,oab,uf){
  const {advogadosDoItem}=require('./djen'),num=String(oab||'').replace(/\D/g,'').replace(/^0+/,'');if(!num||!uf||typeof sbReq!=='function')return null;
  const r=await sbReq('GET','djen_comunicacoes',null,{select:'advogados:payload->destinatarioadvogados',order:'data_disponibilizacao.desc',limit:'8'});
  const linhas=Array.isArray(r?.body)?r.body:Array.isArray(r)?r:[],nomes=new Set();
  for(const x of linhas)for(const a of advogadosDoItem({destinatarioadvogados:x.advogados}))if(a.oab.replace(/^0+/,'')===num&&a.uf===String(uf).toUpperCase()&&a.nome)nomes.add(a.nome.replace(/\s+/g,' ').toUpperCase());
  return nomes.size===1?[...nomes][0].toLowerCase().replace(/(^|\s)(\S+)/g,(m,s,w)=>s+(/^(?:d[aeo]s?|e)$/.test(w)?w:w.charAt(0).toUpperCase()+w.slice(1))):null;
}
module.exports={zip,xml,TIPOS,VAZIO,montar,docx,advogado,qualificacao,nomePelaOab};
