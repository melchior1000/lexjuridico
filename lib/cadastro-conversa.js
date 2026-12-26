'use strict';
// Cadastro pela conversa: abre a ficha, vai marcando o que chegou e o que falta, e só passa o caso para
// Iniciais quando o advogado diz que conferiu. A ficha é o próprio processo no setor Cadastro (o mesmo
// que a tela usa); aqui não há segunda lista de clientes.
const crypto=require('node:crypto');
const Pipeline=require('./office-pipeline');
const Passagens=require('./passagens');
const {cpfValid,cnpjValid,normalizePartyProfile}=require('./party-profile');
const {norm,palavras,TIPOS}=require('./triagem-documentos');

// As mesmas quatro exigências da tela de Cadastro.
const BASE=[{chave:'documento_identidade',nome:'RG ou CNH com CPF'},{chave:'comprovante_endereco',nome:'comprovante de endereço'},{chave:'procuracao',nome:'procuração'},{chave:'contratos',nome:'contrato de honorários'}];
const AREAS=[['previdenciario',/previdenci|\binss\b|aposentad|auxilio[- ]doenca|\bbpc\b|\bloas\b/],['trabalhista',/trabalhist|reclamatoria|verbas rescisorias|horas extras/],['bancario_cdc',/bancari|\bbanco\b|financiament|emprestimo|consignad|busca e apreensao|cedula/],
  ['tributario',/tributari|fiscal|imposto|receita federal|pgfn|iss\b|icms|execucao fiscal/],['familia',/famil|divorcio|pensao aliment|alimentos|guarda|inventario/],['penal',/penal|criminal|crime/],['comercial',/empresarial|comercial|societari/],['administrativo',/administrativ|servidor public|concurso/],['civil',/civel|\bcivil\b|indeniza|dano moral|contrato/]];
function areaDe(texto){const t=norm(texto);for(const [a,rx] of AREAS)if(rx.test(t))return a;return null}
function exigencias(area,catalogo){
  const c=catalogo?.[area],uteis=[],exigidos=BASE.map(x=>({...x}));
  for(const d of c?.probatorios||[])(/^CR[ÍI]TICO/i.test(String(d.detalhes||''))?exigidos:uteis).push({chave:d.id,nome:String(d.nome).toLowerCase().replace(/\binss\b/g,'INSS').replace(/\bcnis\b/g,'CNIS').replace(/\bctps\b/g,'CTPS').replace(/\bfgts\b/g,'FGTS')});
  return{exigidos,uteis};
}
function criarFicha({nome,cpf=null,cnpj=null,telefone=null,area=null,descricao='',adverso=null,origem='telegram',catalogo=null,por='LEX',now=new Date()}){
  const limpo=String(nome||'').replace(/\s+/g,' ').trim().slice(0,160);
  if(limpo.split(' ').length<2&&!cnpj)throw new Error('Preciso do nome completo do cliente.');
  if(cpf&&!cpfValid(cpf))throw new Error('O CPF '+cpf+' não confere (dígito verificador). Confira e mande de novo.');
  if(cnpj&&!cnpjValid(cnpj))throw new Error('O CNPJ '+cnpj+' não confere (dígito verificador). Confira e mande de novo.');
  const pessoa=normalizePartyProfile({nome:limpo,...(cnpj?{tipo_pessoa:'PJ',cnpj}:{tipo_pessoa:'PF',...(cpf?{cpf}:{})})});
  const ficha={id:'cad-'+crypto.randomBytes(8).toString('hex'),nome:adverso?limpo+' x '+String(adverso).slice(0,120):limpo,cliente:limpo,status:'EM_PREP',setor:'autuacao',office_stage:'cadastro',fluxo_setor:'cadastro',
    descricao:String(descricao||'').slice(0,4000),cadastro_conferido:false,bloqueio_peca:true,tipo_pessoa:pessoa.tipo_pessoa,cpf:pessoa.cpf,cnpj:pessoa.cnpj,documento:pessoa.documento,nome_completo:pessoa.nome_completo,razao_social:pessoa.razao_social,
    ...(telefone?{telefone:String(telefone).slice(0,30)}:{}),...(area?{area}:{}),andamentos:[],criado_em:now.toISOString(),preparacao:{origem,por},cadastro:{...exigencias(area,catalogo),recebidos:{},dispensados:{}}};
  return atualizarFalta(ficha);
}
// Caso aberto pela tela ou antes desta mudança: entra com as quatro exigências, sem apagar a lista escrita à mão.
function comCadastro(p,catalogo){
  if(p?.cadastro?.exigidos)return p;
  const aMao=Pipeline.missingDocs(p);
  return{...p,cadastro:{...exigencias(p.area||areaDe([p.descricao,p.nome].join(' ')),catalogo),recebidos:{},dispensados:{},...(aMao?{lista_da_tela:aMao}:{})}};
}
const faltando=p=>(p?.cadastro?.exigidos||[]).filter(x=>!p.cadastro.recebidos?.[x.chave]&&!p.cadastro.dispensados?.[x.chave]);
function atualizarFalta(p){
  const f=faltando(p).map(x=>x.nome),aMao=p.cadastro?.lista_da_tela;
  return{...p,docsFaltantes:[...f,...(aMao?[aMao]:[])].join(', ')};
}
// Marca como RECEBIDO, nunca como conferido: conferir é do advogado.
function receber(p,{tipo,nome,sha256,dados={},catalogo=null,now=new Date()}){
  let x=structuredClone(comCadastro(p,catalogo));
  const chave=TIPOS[tipo]?.chave;
  if(chave)x.cadastro.recebidos[chave]={nome:String(nome||'documento').slice(0,200),sha256:sha256||null,em:now.toISOString()};
  // Campo vazio é preenchido com o que está escrito no documento; diferença vira aviso, nada é trocado.
  const diferencas=[],novos=[],campos=[['cpf','CPF'],['data_nascimento','nascimento'],['endereco','endereço'],['cep','CEP']];
  const doCliente=!dados.nome||palavras(dados.nome)===palavras(x.nome_completo||x.cliente||x.nome);
  if(dados.nome&&!doCliente)diferencas.push('o nome no documento é '+dados.nome+', e a ficha é de '+(x.nome_completo||x.cliente||x.nome));
  else for(const [k,rot] of campos){
    if(!dados[k])continue;
    // O endereço do comprovante vale; o que aparece de passagem em contrato ou petição, não.
    if((k==='endereco'||k==='cep')&&!['comprovante_endereco','procuracao'].includes(tipo))continue;
    const atual=String(x[k]||'').trim();
    if(!atual){x[k]=dados[k];if(k==='cpf'){x.documento=dados[k];x.tipo_pessoa=x.tipo_pessoa||'PF'}novos.push(rot+' '+dados[k])}
    else if(palavras(atual)!==palavras(dados[k])&&k!=='endereco')diferencas.push(rot+' no documento é '+dados[k]+', e na ficha é '+atual);
  }
  return{processo:atualizarFalta(x),chave:chave||null,novos,diferencas};
}
function dispensar(p,chaveOuNome,{por='LEX',catalogo=null,now=new Date()}={}){
  let x=structuredClone(comCadastro(p,catalogo));const t=palavras(chaveOuNome);
  const item=x.cadastro.exigidos.find(e=>e.chave===chaveOuNome)||x.cadastro.exigidos.find(e=>palavras(e.nome).split(' ').some(w=>w.length>3&&t.split(' ').includes(w)));
  if(!item)return null;
  x.cadastro.dispensados[item.chave]={por,em:now.toISOString()};
  return{processo:atualizarFalta(x),item};
}
function situacao(p,catalogo){
  const x=comCadastro(p,catalogo),c=x.cadastro,f=faltando(x),nome=e=>e.nome;
  const rec=[...c.exigidos,...c.uteis].filter(e=>c.recebidos[e.chave]).map(nome),disp=c.exigidos.filter(e=>c.dispensados[e.chave]).map(nome),uteis=c.uteis.filter(e=>!c.recebidos[e.chave]).map(nome);
  return{recebidos:rec,dispensados:disp,faltam:f.map(nome),uteis,lista_da_tela:c.lista_da_tela||null,completo:!f.length&&!c.lista_da_tela};
}
function texto(p,catalogo){
  const s=situacao(p,catalogo),l=[];
  l.push(s.completo?'O cadastro de '+quem(p)+' está completo e falta só você conferir.':'No cadastro de '+quem(p)+' falta '+[...s.faltam,...(s.lista_da_tela?[s.lista_da_tela]:[])].join(', ')+'.','');
  if(s.recebidos.length)l.push('- Chegou: '+s.recebidos.join(', ')+'.');
  if(s.dispensados.length)l.push('- Dispensado por você: '+s.dispensados.join(', ')+'.');
  if(!p.cpf&&!p.cnpj)l.push('- Sem CPF na ficha ainda.');
  if(s.uteis.length)l.push('- Ajuda neste tipo de caso: '+s.uteis.slice(0,4).join(', ')+'.');
  return l.join('\n').trim();
}
const quem=p=>p.cliente||p.nome_completo||p.razao_social||p.nome||'cliente';
async function conferirEEncaminhar(processStore,id,{por='admin',catalogo=null}={}){
  const estado=await processStore.read(),p=estado.processes.find(x=>String(x.id)===String(id));
  if(!p)throw new Error('Não achei esse cadastro.');
  if(Pipeline.stageOf(p)!=='cadastro')throw new Error('Esse caso já saiu do Cadastro. Está em '+Passagens.ROTULO[Pipeline.stageOf(p)]+'.');
  const x=comCadastro(p,catalogo),s=situacao(x,catalogo);
  if(!s.completo)throw new Error('Ainda falta '+[...s.faltam,...(s.lista_da_tela?[s.lista_da_tela]:[])].join(', ')+'. Mande o documento ou diga que não se aplica.');
  const lista=Object.fromEntries(x.cadastro.exigidos.map(e=>[e.chave,x.cadastro.recebidos[e.chave]?'ok':'nao_se_aplica']));
  await Pipeline.confirmAndForwardRegistration(processStore,id,lista,por);
  return Passagens.gravar(processStore,id,{de:'cadastro',para:'iniciais',agente:'Redação',motivo:'Cadastro conferido pelo advogado.',achados:['Documentos: '+[...s.recebidos,...s.dispensados.map(d=>d+' (dispensado)')].join(', ')],por});
}
// Já existe? CPF/CNPJ igual é a mesma pessoa; nome igual pode ser homônimo e vira pergunta.
function parecidos(processos,{nome,cpf,cnpj}){
  const d=v=>String(v||'').replace(/\D/g,''),doc=d(cpf||cnpj),n=palavras(nome);
  return processos.filter(p=>(doc&&[p.cpf,p.cnpj,p.documento].map(d).includes(doc))||(n&&[p.cliente,p.nome_completo,p.razao_social,String(p.nome||'').split(/\s+x\s+/i)[0]].some(v=>palavras(v)===n)));
}
module.exports={BASE,areaDe,exigencias,criarFicha,comCadastro,faltando,receber,dispensar,situacao,texto,quem,conferirEEncaminhar,parecidos};
