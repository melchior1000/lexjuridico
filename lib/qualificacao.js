'use strict';
// Qualificação do cliente (CPC, art. 319, II): estado civil, profissão, RG, nacionalidade e endereço.
// Lê do documento só o que tem rótulo ou posição certa, e lê da fala do escritório ("casada, lavradora,
// RG MG-1.234.567 SSP/MG"). O que não reconhece volta como não entendido; nada é deduzido.
const {cpfValid,formatCpf}=require('./party-profile');
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const digitos=v=>String(v||'').replace(/\D/g,'');

const CIVIL=/\b(solteir[oa]|casad[oa]|divorciad[oa]|vi[uú]v[oa]|separad[oa] judicialmente|(?:em |conviv\w+ em )?uni[aã]o est[aá]vel|convivente)\b/i;
const NACAO=/\b(brasileir[oa]|portugues[a]?|argentin[oa]|paraguai[oa]|bolivian[oa]|venezuelan[oa]|haitian[oa]|uruguai[oa]|colombian[oa]|peruan[oa]|chilen[oa]|italian[oa]|chin[eê]s[a]?)\b/i;
const PROFISSAO=/^(?:lavrador|agricultor|pecuarista|produtor|trabalhador|aposentad|pensionista|do lar|dona de casa|pedreiro|servente|pintor|carpinteiro|marceneiro|eletricista|encanador|mecanic|motorista|caminhoneir|tratorista|operador|vaqueir|professor|pedagog|enfermeir|medic|dentista|psicolog|farmaceutic|engenheir|arquitet|contador|contabilista|administrador|advogad|policial|militar|bombeir|vigilante|porteir|zelador|vendedor|comerciante|comerciari|empresari|autonom|microempreendedor|servidor|funcionari|domestic|empregad|diarista|faxineir|cozinheir|garcom|garconete|cabeleireir|manicure|costureir|estudante|desempregad|bancari|auxiliar|assistente|tecnic|secretari|recepcionista|atendente|balconista|gerente|corretor|fotograf|jornalista|artesa|pescador|acougueir|padeir|soldador|serralheir|cuidador|baba|agente|analista|garimpeir|representante comercial)[a-z]*\b/;
const UF='AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO';
const ORGAO=String.raw`(SSP|SESP|SDS|SJS|SJTC|SEJUSP|PCMG|PC|PMMG|IFP|DETRAN|DIC|IGP|ITEP|IIRGD|MTE|CTPS|OAB|CREA|CRM)`;
const RG_NUM=String.raw`((?:(?:${UF})[- ]?)?\d[\d.]{4,12}(?:-?[\dXx])?)`;

function orgaoDe(t){const m=String(t||'').match(new RegExp('\\b'+ORGAO+'\\s*[-/–. ]*\\s*('+UF+')?\\b'));return m?m[1]+(m[2]?'/'+m[2]:''):null}
function rgDe(texto){
  const t=String(texto||'');
  // CNH: número, órgão e UF na linha de baixo do rótulo.
  const cnh=t.match(new RegExp(String.raw`DOC\.?\s*(?:DE\s*)?IDENTIDADE[^\n]*[\n:]\s*`+RG_NUM+String.raw`\s+`+ORGAO+String.raw`\s*[-/ ]?\s*(${UF})?`,'i'));
  if(cnh)return valido(cnh[1],cnh[2].toUpperCase()+(cnh[3]?'/'+cnh[3].toUpperCase():''));
  const m=t.match(new RegExp(String.raw`(?:registro geral|c[eé]dula de identidade|carteira de identidade|\bidentidade|\bR\.?G\.?)(?:\s*\(?RG\)?)?\s*(?:n\.?[º°o]?\.?|sob o n\.?[º°o]?\.?)?\s*[:\n-]?\s*`+RG_NUM+String.raw`(?!\d)([^\n]{0,30})`,'i'));
  return m?valido(m[1],orgaoDe(m[2])||orgaoDe((t.match(/[ÓO]RG[ÃA]O\s*(?:EMISSOR|EXPEDIDOR)\s*[:\n]?\s*([^\n]{2,30})/i)||[])[1])):null;
  // Na identidade nova o número é o próprio CPF: aí não existe RG separado para copiar.
  function valido(n,orgao){const d=digitos(n);if(d.length<5||cpfValid(d))return null;return{rg:n.trim().replace(/[.\s]+$/,'').toUpperCase(),orgao_emissor:orgao}}
}
// O que a identidade, a CNH e a qualificação escrita em procuração ou contrato trazem.
function doDocumento(texto){
  const t=String(texto||'').replace(/\r/g,''),out={},rg=rgDe(t);
  if(rg){out.rg=rg.rg;if(rg.orgao_emissor)out.orgao_emissor=rg.orgao_emissor}
  const civil=t.match(new RegExp(String.raw`estado civil\s*[:\n]?\s*`+CIVIL.source.replace(/\\b/g,''),'i'))||t.slice(0,4000).match(new RegExp('brasileir[oa]\\s*,\\s*'+CIVIL.source,'i'));
  if(civil)out.estado_civil=civil[1].toLowerCase();
  const nac=t.match(/nacionalidade\s*[:\n]?\s*([A-Za-zÀ-ÿ]{5,20})/i);
  if(nac&&NACAO.test(nac[1]))out.nacionalidade=nac[1].toLowerCase();
  else if(civil&&/^brasileir/i.test(civil[0]))out.nacionalidade=civil[0].match(/^\w+/)[0].toLowerCase();
  else if(new RegExp(String.raw`natural(?:idade)?\s*(?:de\s*)?[:\n]?\s*[A-Za-zÀ-ÿ' ]{3,40}\s*[-/–(]\s*(?:${UF})\b`,'i').test(t))out.nacionalidade='brasileiro(a)';
  const prof=t.match(/profiss[ãa]o\s*[:\n]\s*([A-Za-zÀ-ÿ ]{4,50}?)\s*(?=\n|,|;|\.|$)/i)||(civil&&t.slice(t.indexOf(civil[0])+civil[0].length).match(/^\s*,\s*([a-zà-ÿ ]{4,50}?)\s*,/));
  if(prof&&PROFISSAO.test(norm(prof[1])))out.profissao=prof[1].trim().toLowerCase();
  return out;
}
const LOGRADOURO=/^\s*(?:RUA|R\.|R |AV\.?|AVENIDA|TRAVESSA|TV\.?|PRA[ÇC]A|P[ÇC]A?\.?|ALAMEDA|AL\.?|ROD\.?|RODOVIA|ESTRADA|EST\.?|FAZ\.?|FAZENDA|S[ÍI]TIO|CH[ÁA]CARA|QUADRA|QD\.?|Q\.|CONJ\.?|SETOR|VILA|POVOADO|ASSENTAMENTO|PA )\s*\S/i;
// Conta de luz e de água quase nunca tem o rótulo "Endereço": ele vem logo abaixo do nome do titular.
// O endereço da própria companhia não segue o nome do cliente, então não é confundido.
// Conta de luz vem em maiúsculas; na procuração fica "Rua das Acácias, 120, Centro, Cidade Modelo - MG".
const semCaixaAlta=t=>/[a-zà-ÿ]/.test(t)?t:t.toLowerCase().replace(/[a-zà-ÿ]+/g,(w,i)=>i&&/^(?:d[aeo]s?|e)$/.test(w)?w:new RegExp('^(?:'+UF+')$','i').test(w)&&/[-\/]\s*$/.test(t.slice(0,i))?w.toUpperCase():w.charAt(0).toUpperCase()+w.slice(1));
function enderecoDaConta(texto,nome){
  const alvo=norm(nome).replace(/[^a-z0-9 ]/g,'');if(alvo.split(' ').length<2)return null;
  const linhas=String(texto||'').replace(/\r/g,'').split('\n').map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean);
  for(let i=0;i<linhas.length;i++){
    if(!norm(linhas[i]).replace(/[^a-z0-9 ]/g,'').includes(alvo))continue;
    for(let j=i+1;j<Math.min(linhas.length,i+4);j++){
      if(!LOGRADOURO.test(linhas[j]))continue;
      const partes=[];
      for(let k=j;k<Math.min(linhas.length,j+4);k++){
        const l=linhas[k];if(k>j&&/[:$]|\bCPF\b|\bCNPJ\b|vencimento|instala[çc][ãa]o|consumo|kwh|\bm3\b/i.test(l.replace(/\bCEP\s*:/i,'CEP')))break;
        const cep=l.match(/\b(\d{5}-?\d{3})\b/);partes.push(l.replace(/\bCEP\b\s*:?\s*/i,'').replace(/\b\d{5}-?\d{3}\b/,'').replace(/^[\s,-]+|[\s,-]+$/g,''));
        if(cep||new RegExp('[-/ ](?:'+UF+')$').test(l))return montar(partes,cep?.[1]||(linhas[k+1]||'').match(/^\s*(?:CEP\s*:?\s*)?(\d{5}-?\d{3})\b/)?.[1]);
      }
      return montar(partes,null);
    }
  }
  return null;
  function montar(partes,cep){return{endereco:semCaixaAlta(partes.filter(Boolean).join(', ').slice(0,200)),...(cep?{cep:digitos(cep).replace(/(\d{5})(\d{3})/,'$1-$2')}:{})}}
}

// ---- Fala do escritório ----
const ROTULOS=[['orgao_emissor',/^(?:orgao (?:emissor|expedidor))\b/],['estado_civil',/^estado civil\b/],['profissao',/^(?:profissao|trabalha como|e profissao)\b/],['nacionalidade',/^nacionalidade\b/],['data_nascimento',/^(?:nascid[oa](?: em)?|data de nascimento|nascimento)\b/],
  ['rg',/^(?:rg|identidade)\b/],['cpf',/^cpf\b/],['cep',/^cep\b/],['endereco',/^(?:endereco|mora (?:na|no|em)|residente (?:e domiciliad[oa] )?(?:na|no|em))\b/],['telefone',/^(?:telefone|celular|whatsapp|fone)\b/],['email',/^e-?mail\b/],['representante',/^(?:representante|socio administrador|socia administradora)\b/]];
const NOME_CAMPO={rg:'RG',orgao_emissor:'órgão do RG',estado_civil:'estado civil',profissao:'profissão',nacionalidade:'nacionalidade',data_nascimento:'nascimento',cpf:'CPF',cep:'CEP',endereco:'endereço',telefone:'telefone',email:'e-mail',representante:'representante',nome_completo:'nome completo'};
function valorDe(campo,bruto){
  const v=String(bruto||'').replace(/^\s*(?:é|eh|=|:|n[º°o]\.?)\s*/i,'').replace(/[.;]\s*$/,'').trim();if(!v)return null;
  if(campo==='cpf'){const d=digitos(v);return cpfValid(d)?{cpf:formatCpf(d)}:null}
  if(campo==='rg'){const m=v.match(new RegExp('^'+RG_NUM+'(.*)$','i'));if(!m||digitos(m[1]).length<5)return null;const o=orgaoDe(m[2].toUpperCase());return{rg:m[1].toUpperCase().replace(/[.\s]+$/,''),...(o?{orgao_emissor:o}:{})}}
  if(campo==='orgao_emissor'){const o=orgaoDe(v.toUpperCase());return o?{orgao_emissor:o}:null}
  if(campo==='estado_civil'){const m=v.match(CIVIL);return m?{estado_civil:m[1].toLowerCase()}:null}
  if(campo==='nacionalidade')return NACAO.test(v)?{nacionalidade:v.toLowerCase().slice(0,40)}:null;
  if(campo==='cep'){const d=digitos(v);return d.length===8?{cep:d.replace(/(\d{5})(\d{3})/,'$1-$2')}:null}
  if(campo==='data_nascimento'){const m=v.match(/\d{2}\/\d{2}\/\d{4}/);return m&&require('./triagem-documentos').dataValida(m[0])?{data_nascimento:m[0]}:null}
  if(campo==='email')return/^\S+@\S+\.\S+$/.test(v)?{email:v}:null;
  if(campo==='nome_completo')return v.split(/\s+/).length>=2&&!/\d/.test(v)?{nome_completo:v.replace(/\s+/g,' ').slice(0,160),cliente:v.replace(/\s+/g,' ').slice(0,160)}:null;
  if(campo==='telefone')return digitos(v).length>=10?{telefone:v.slice(0,30)}:null;
  return v.length>=3?{[campo]:v.slice(0,200)}:null;
}
// "casada, lavradora, RG MG-1.234.567 SSP/MG, CEP 38610-000". Endereço vai até o próximo rótulo, porque tem vírgula.
function daFala(texto){
  const dados={},nao=[],t=String(texto||'').replace(/\s+/g,' ').trim();
  const partes=t.split(/\s*[,;]\s*|\s+e\s+(?=(?:rg|cpf|cep|telefone|profiss|estado civil|nacionalidade|e-?mail|endere)\b)/i).filter(Boolean);
  for(let i=0;i<partes.length;i++){
    let p=partes[i];const n=norm(p),r=ROTULOS.find(([,rx])=>rx.test(n));
    if(r){
      const bruto=p.slice((n.match(r[1])||[''])[0].length);let v=bruto;
      if(r[0]==='endereco')while(i+1<partes.length&&!soltos(partes[i+1])&&!ROTULOS.some(([,rx])=>rx.test(norm(partes[i+1]))))v+=', '+partes[++i];
      const x=valorDe(r[0],v);if(x)Object.assign(dados,x);else nao.push(p);continue;
    }
    const s=soltos(p);if(s)Object.assign(dados,s);
    else if(LOGRADOURO.test(p)&&!dados.endereco){let v=p;while(i+1<partes.length&&!soltos(partes[i+1])&&!ROTULOS.some(([,rx])=>rx.test(norm(partes[i+1]))))v+=', '+partes[++i];dados.endereco=v.slice(0,200)}
    else nao.push(p);
  }
  return{dados,nao};
}
function soltos(p){
  const n=norm(p).replace(/^(?:e|é|ela e|ele e|ela é|ele é) /,'');
  if(CIVIL.test(p)&&n.split(' ').length<=5)return{estado_civil:p.match(CIVIL)[1].toLowerCase()};
  if(NACAO.test(p)&&n.split(' ').length<=2)return{nacionalidade:p.match(NACAO)[1].toLowerCase()};
  if(PROFISSAO.test(n)&&n.split(' ').length<=6)return{profissao:p.trim().replace(/^e\s+/i,'').toLowerCase()};
  const d=documento(p);return d;
}
function documento(p){const d=digitos(p);return d.length===11&&/^[\d.\-\s]+$/.test(p)&&cpfValid(d)?{cpf:formatCpf(d)}:null}

// O que a procuração e a declaração precisam e a ficha ainda não tem.
const ehPJ=p=>p?.tipo_pessoa==='PJ'||(!!p?.cnpj&&!p?.cpf);
function faltam(p={}){
  const cheio=k=>!!String(p[k]||'').trim(),l=ehPJ(p)?['cnpj','endereco','representante']:['nacionalidade','estado_civil','profissao','rg','cpf','endereco'];
  return l.filter(k=>!cheio(k)).map(k=>({campo:k,nome:k==='cnpj'?'CNPJ':NOME_CAMPO[k]}));
}
module.exports={doDocumento,enderecoDaConta,daFala,valorDe,faltam,ehPJ,NOME_CAMPO,CIVIL};
