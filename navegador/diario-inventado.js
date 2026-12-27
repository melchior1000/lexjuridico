'use strict';
// Diário inventado, do tamanho que se pedir, para testar O que fazer e Clientes com a carteira cheia.
// Os textos imitam o jeito dos tribunais; nomes, números, lugares e valores são inventados. O banco é
// de mentira (na memória) e quem lê é o código de verdade do LEX (lib/carteira-diario.js).
const Carteira=require('../lib/carteira-diario'),Tratamento=require('../lib/djen-tratamento'),Contatos=require('../lib/contatos');
const NOMES='Aparecida,Benedito,Celina,Davi,Eunice,Francisco,Geralda,Helena,Iracema,Joaquim,Lourdes,Manoel,Neide,Otávio,Pedrina,Raimundo,Sebastiana,Tarcísio,Valdete,Zilda,Antônia,Bernardo,Conceição,Dirceu'.split(',');
const MEIO='Aurora,Barra,Campo,Divino,Encanto,Flores,Graça,Horizonte,Ipê,Jardim,Lagoa,Mata,Norte,Oliva,Pedra,Ribeira,Serra,Terra,Vale'.split(',');
const nome=i=>NOMES[i%NOMES.length]+' '+MEIO[Math.floor(i/NOMES.length+i)%MEIO.length]+' Modelo'+(i>=NOMES.length*MEIO.length?' '+(Math.floor(i/(NOMES.length*MEIO.length))+1):'');
const mais=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
const br=d=>d.split('-').reverse().join('/');
const util=d=>{while([0,6].includes(new Date(d+'T12:00:00Z').getUTCDay()))d=mais(d,-1);return d};
function cnj(seq,ano,seg){const s=String(seq).padStart(7,'0'),r=98n-BigInt(s+ano+seg+'00')%97n;return s+String(r).padStart(2,'0')+ano+seg}
const EVENTO=t=>'ATO ORDINATÓRIO Intimação realizada no sistema eproc. O ato refere-se ao seguinte evento: Evento 16 - 01/12/2026 - '+t;
// [peso, há quantos dias saiu, texto, classe, tipo]
const JEF='PROCEDIMENTO DO JUIZADO ESPECIAL CÍVEL',REC='RECURSO INOMINADO CÍVEL',CUMP='CUMPRIMENTO DE SENTENÇA CONTRA A FAZENDA PÚBLICA';
const MODELOS=h=>[
  [1,8,'ATO ORDINATÓRIO Incluo o processo na pauta de PERÍCIA MÉDICA do dia '+br(mais(h,11)).replace(/\//g,'.')+' às 09h40min, a ser realizada na Sala de Perícias da Justiça Federal de Cidade Exemplo, localizada na Rua Modelo, nº 10, Centro. ATENÇÃO: Comparecer munida de documento pessoal com foto, exames, laudos e receitas. Estar presente com antecedência de 10 minutos. Não comparecendo a parte autora, sem justificativa, o processo será encaminhado para sentença extintiva. O perito deverá apresentar o laudo em 15 (quinze) dias. Fica a parte autora intimada para, querendo, formular quesitos e indicar assistente técnico. Prazo de 10 (dez) dias. Após, citação do INSS para apresentar resposta no prazo de 30 (trinta) dias. Intimação da parte autora para manifestação sobre o laudo médico no prazo de 05 (cinco) dias. Trata-se de ação em que a parte autora pretende a concessão de auxílio-doença em face do INSS.',JEF],
  [2,10,'ATO ORDINATÓRIO O presente processo foi incluído na pauta de audiência do dia '+br(mais(h,46))+' 14:30:00, com a finalidade de colher-se o depoimento da parte autora. A audiência será realizada de forma presencial, na sala de audiências da Justiça Federal de Cidade Exemplo.',JEF],
  [1,11,'DESPACHO Manifeste-se a parte autora em 48 (quarenta e oito) horas sobre a certidão do oficial de justiça.',JEF],
  [22,11,'ATO ORDINATÓRIO Vista à parte autora para se manifestar sobre o laudo pericial, no prazo de 10 (dez) dias.',JEF],
  [24,12,'SENTENÇA Ante o exposto, JULGO IMPROCEDENTE o pedido, resolvendo o mérito nos termos do art. 487, I, do Código de Processo Civil. Trata-se de ação em que se requer benefício assistencial (BPC) em face do INSS. Defiro os benefícios da justiça gratuita. Sem custas e honorários (art. 55 da Lei 9.099/95). Havendo recurso, intime-se a parte recorrida para contrarrazões no prazo de 10 (dez) dias. Após o trânsito em julgado, arquivem-se os autos.',JEF],
  [16,12,'ABRA-SE VISTA à parte autora para manifestação acerca da proposta de acordo apresentada nos autos, no prazo de 5 (cinco) dias.',JEF],
  [14,13,'DESPACHO Intime-se a parte autora para emendar a inicial, no prazo de 15 (quinze) dias, sob pena de indeferimento da inicial, juntando comprovante de residência atualizado.',JEF],
  [18,11,'ACÓRDÃO A 1ª Turma Recursal de Exemplo decidiu, por unanimidade, NEGAR PROVIMENTO AO RECURSO DA PARTE AUTORA, nos termos do voto do Relator. RECORRENTE : (AUTOR)',REC],
  [9,11,'SENTENÇA Ante o exposto, JULGO PROCEDENTE O PEDIDO AUTORAL, nos termos do art. 487, I, do CPC.',JEF],
  [23,14,EVENTO('Perícia designada'),JEF],[7,14,EVENTO('Audiência de Conciliação designada - meio eletrônico'),JEF],[30,13,EVENTO('LAUDO PERICIAL'),JEF],[32,12,EVENTO('Juntado(a)'),JEF],
  [40,29,'FINALIDADE: Intimá-los(as), via DJEN, acerca do(a) ato ordinatório / despacho / decisão proferido(a), relacionado(a) a perícia, nos autos do processo em epígrafe. Prazo: 10 dias.',JEF],
  [30,28,'Vista à parte autora para, querendo, manifestar-se acerca da contestação, no prazo de 10 (dez) dias.',JEF],
  [16,15,'SENTENÇA Homologo o acordo entabulado pelas partes. Expeça-se de imediato a RPV.',JEF],
  [9,20,'ATO ORDINATÓRIO Intime-se a parte autora acerca da disponibilidade do crédito da RPV para saque na data informada no Demonstrativo de Pagamento.',CUMP],
  [8,12,'Tendo em vista o trânsito em julgado, intime-se a parte autora para, no prazo de 10 (dez) dias, apresentar planilha de cálculos referente aos valores devidos.',JEF],
  [12,16,'EXTRATO DE ATA DA SESSÃO VIRTUAL A 1ª TURMA RECURSAL DE EXEMPLO DECIDIU, POR UNANIMIDADE, NEGAR PROVIMENTO AO RECURSO DA PARTE AUTORA. RECORRENTE : (AUTOR)',REC,'Ata de sessão'],
  [4,13,'DECISÃO Trata-se de ação de cobrança cumulada com reparação de danos, ajuizada em 2026 (valor da causa de R$ 25.000,00). Intime-se a parte autora para se manifestar sobre a contestação, no prazo de 15 (quinze) dias. Após, voltem conclusos para saneamento.','PROCEDIMENTO COMUM CÍVEL'],
  [6,18,EVENTO('Remetidos os Autos à Vara/Turma de Origem - Central de Perícias'),JEF],[3,18,'Processo distribuído por sorteio à 2ª Turma Recursal de Exemplo.',REC,'Lista de distribuição']
];
function gerar(total,hoje){
  const modelos=MODELOS(hoje),peso=modelos.reduce((s,m)=>s+m[0],0),fila=[];
  modelos.forEach((m,i)=>{for(let k=0;k<Math.max(1,Math.round(m[0]*total/peso));k++)fila.push(i)});
  // Um de cada para começar; o resto na proporção da carteira de verdade.
  const rows=[];
  for(let i=0;i<total;i++){
    const m=modelos[i]||modelos[fila[(i*31)%fila.length]],trf1=i%3===0,cliente=nome(i%Math.max(1,Math.round(total*.96))),comum=/COMUM/.test(m[3]),n=cnj(2000000+i*3,'2026',comum?'8130000':trf1?'4013400':'4063818');
    const linha=(id,mod)=>({djen_id:String(id),status:'orfa',cnj:n,tribunal:comum?'TJMG':trf1?'TRF1':'TRF6',tipo:mod[4]||'Intimação',data_disponibilizacao:util(mais(hoje,-mod[1])),data_publicacao:null,processo_id:null,prazo_cunhado:false,prazo_sugestao:null,motivo_cancelamento:null,numero_oab:'100001',uf_oab:'MG',
      texto:mod[3]+' AUTOR : '+cliente.toUpperCase()+' ADVOGADO(A) : ANA MODELO (OAB MG100001) '+mod[2],advogados:[{advogado:{nome:'ANA MODELO',numero_oab:'100001',uf_oab:'MG'}}],destinatarios:[{nome:cliente.toUpperCase(),polo:'A'},...(comum?[{nome:'EMPRESA MODELO LTDA',polo:'P'}]:trf1?[{nome:'INSTITUTO NACIONAL DO SEGURO SOCIAL',polo:'P'}]:[])],classe:mod[3],orgao:comum?'1ª Vara Cível da Comarca de Cidade Exemplo':trf1?'Juizado Federal de Exemplo':'Vara Federal de Cidade Exemplo',link:null});
    rows.push(linha(700000+i,m));
    if(i%6===0)rows.push(linha(800000+i,modelos[13]));
  }
  return rows;
}
// Um caso do próprio escritório, com as fichas como as pessoas anotam: número pela metade, dois processos
// numa linha, número antigo do tribunal e nenhum número. O Diário traz dois dos processos.
const mascara=c=>c.replace(/(\d{7})(\d\d)(\d{4})(\d)(\d\d)(\d{4})/,'$1-$2.$3.$4.$5.$6');
function casoInventado(hoje){
  const A=cnj(3000101,'2024','8130001'),B=cnj(3000202,'2024','8130001'),C=cnj(3000303,'2025','8130001'),D=cnj(3000404,'2025','8130000'),x=c=>mascara(c).replace(/-\d\d\./,'-xx.');
  const ficha=(id,nome,numero)=>({id,nome:'Madeireira Modelo — '+nome,grupo:'Madeireira Modelo',numero,partes:'Ana Modelo vs. Madeireira Modelo / Beto',tribunal:'Vara Cível de Cidade Exemplo',status:'ATIVO',tipo:'judicial'});
  const linha=(id,c,dias,texto,classe)=>({djen_id:String(id),status:'orfa',cnj:c,tribunal:'TJMG',tipo:'Intimação',data_disponibilizacao:util(mais(hoje,-dias)),data_publicacao:null,processo_id:null,prazo_cunhado:false,prazo_sugestao:null,texto,classe,orgao:'2ª Vara Cível de Cidade Exemplo',link:null,motivo_cancelamento:null,numero_oab:'100001',uf_oab:'MG',
    advogados:[{advogado:{nome:'ANA MODELO',numero_oab:'100001',uf_oab:'MG'}}],destinatarios:[{nome:'ANA MODELO',polo:'A'},{nome:'MADEIREIRA MODELO LTDA',polo:'P'}]});
  const S=cnj(3000505,'2025','8130001'),sigilo={...linha(910003,S,6,'Processo sob sigilo, conforme legislação aplicável. Para mais informações, consulte os autos por meio do Sistema PJe.','PROCEDIMENTO COMUM CÍVEL'),destinatarios:[{nome:'B. M. D. S.',polo:'A'}]};
  return{numeros:{A,B,C,D,S},fichas:[{id:9100,nome:'Segredo de justiça · nome a informar',cliente:null,segredo:true,nome_no_diario:'B. M. D. S.',origem_cadastro:'diario',numero:mascara(S),tribunal:'TJMG',vara:'2ª Vara Cível de Cidade Exemplo',status:'ATIVO',tipo:'judicial'},ficha(9001,'Obrigação de Fazer',mascara(A)),ficha(9002,'Monitória + Execução',x(B)+' / '+x(C)),ficha(9003,'Recursos','AI '+mascara(D)+' / Ap 1.0000.25.000001-0/001'),ficha(9004,'Representação','Em apuração')],
    rows:[linha(910001,A,9,'DESPACHO Manifestem-se as partes sobre o laudo, no prazo de 15 (quinze) dias.','PROCEDIMENTO COMUM CÍVEL'),linha(910002,B,25,'Recorrente(s) - ANA MODELO; Recorrido(a)(s) - MADEIREIRA MODELO LTDA; Remessa para ciência do despacho/decisão','RECURSO ESPECIAL'),sigilo]};
}
// Processos que a busca pelo nome do advogado achou e o LEX não conhece: outra inscrição e um homônimo.
function achadosPeloNome(hoje){
  const linha=(id,seq,seg,trib,dias,[nome,oab,uf],partes,texto,classe,orgao)=>({djen_id:String(id),status:'orfa',cnj:cnj(seq,'2025',seg),tribunal:trib,tipo:'Intimação',data_disponibilizacao:util(mais(hoje,-dias)),data_publicacao:null,processo_id:null,prazo_cunhado:false,prazo_sugestao:null,texto,classe,orgao,numero_oab:'NOME',uf_oab:'NM',
    inscricao:{nome,oab,uf},advogados:[{advogado:{nome,numero_oab:oab,uf_oab:uf}}],destinatarios:partes.map((n,i)=>({nome:n,polo:i?'P':'A'}))});
  const outra=['ANA MODELO','200002','ES'],homonima=['ANA MODELO DE TAL','300003','SP'];
  return[linha(920001,4000101,'8260002','TJSP',4,outra,['COMPANHIA EXEMPLO S/A','ANA MODELO'],'DESPACHO Manifeste-se o executado sobre o laudo, no prazo de 15 (quinze) dias.','EXECUÇÃO DE TÍTULO EXTRAJUDICIAL','1ª Vara Cível de Cidade Exemplo'),
    linha(920002,4000202,'8090051','TJGO',9,outra,['LAVOURA MODELO LTDA','BANCO EXEMPLO S/A'],'SENTENÇA Homologo o acordo.','PROCEDIMENTO COMUM CÍVEL','2ª Vara Cível de Cidade Exemplo'),
    linha(920003,4000303,'8260100','TJSP',20,homonima,['PESSOA QUALQUER','OUTRA PESSOA'],'DESPACHO Ciência às partes.','DIVÓRCIO','3ª Vara de Família de Cidade Exemplo')];
}
const PREFIXOS=['/api/escritorio/providencias','/api/escritorio/carteira/diario'];
function novoDiario({total=60,hoje,processos=[],leitura,caso=false,sigilo=false,peloNome=false}){
  const rows=gerar(total,hoje),reg=new Map(),dono={ps:structuredClone(processos)},inventado=caso?casoInventado(hoje):null;
  if(inventado&&!sigilo){inventado.fichas=inventado.fichas.filter(f=>!f.segredo);inventado.rows=inventado.rows.filter(r=>r.djen_id!=='910003')}
  if(inventado){rows.push(...inventado.rows);dono.ps.push(...inventado.fichas)}
  if(peloNome)rows.push(...achadosPeloNome(hoje));
  const filtra=q=>{let l=rows;for(const [k,v] of Object.entries(q||{})){const s=String(v);if(['select','or','order','limit','offset'].includes(k))continue;
    if(s.startsWith('gte.'))l=l.filter(r=>r[k]>=s.slice(4));else if(s.startsWith('lt.'))l=l.filter(r=>r[k]<s.slice(3));else if(s.startsWith('gt.'))l=l.filter(r=>r[k]>s.slice(3));else if(s.startsWith('eq.'))l=l.filter(r=>String(r[k])===s.slice(3));else if(s.startsWith('in.(')){const z=new Set(s.slice(4,-1).split(','));l=l.filter(r=>z.has(String(r[k])))}else if(s==='not.is.true')l=l.filter(r=>r[k]!==true)}
    return q?.or?l.filter(r=>r.status!=='casada'||r.prazo_cunhado!==true):l};
  const sbReq=async(m,t,b,q)=>{if(m==='POST'){const tem=new Set(rows.map(r=>r.djen_id)),novas=[].concat(b).filter(r=>!tem.has(r.djen_id)).map(r=>({prazo_cunhado:false,prazo_sugestao:null,processo_id:null,...r,destinatarios:r.payload?.destinatarios,advogados:r.payload?.destinatarioadvogados,classe:r.payload?.nomeClasse,orgao:r.payload?.nomeOrgao}));rows.push(...novas);return{ok:true,status:201,body:novas}}const l=filtra(q);if(/desc/.test(q?.order||''))l.sort((x,y)=>String(y.data_disponibilizacao).localeCompare(String(x.data_disponibilizacao)));if(m==='PATCH'){for(const r of l)Object.assign(r,b);return{ok:true,status:200,body:l}}const de=Number(q?.offset)||0;return{ok:true,status:200,body:l.slice(de,de+(Number(q?.limit)||1e9)).map(r=>({...r}))}};
  const records={request:sbReq,async read(k){return reg.has(k)?{value:reg.get(k)}:null},async change(k,f){const v=f(reg.get(k));if(v!==undefined)reg.set(k,v);return reg.get(k)},async list(){return[]}};
  const processStore={async read(){return{version:1,processes:structuredClone(dono.ps)}},async mutate(f){const c=structuredClone(dono.ps),value=await f(c);dono.ps=c;return{value,processes:c}}};
  const deps={sbReq,records,processStore},perfil='admin';
  async function responder(metodo,url,b={}){
    const u=new URL(url),p=u.pathname,now=new Date();
    try{
      if(p==='/api/escritorio/providencias')return[200,{...await Carteira.montarPainel(deps,{now}),leitura}];
      if(p.endsWith('/providencias/resumo'))return[200,await Carteira.resumoDoProcesso(deps,{cnj:u.searchParams.get('cnj'),id:u.searchParams.get('id')},{now})];
      if(p.endsWith('/providencias/ler'))return[200,await Carteira.verPublicacao(deps,u.searchParams.get('id'),{now})];
      if(p.endsWith('/providencias/marcar'))return[200,await Tratamento.tratarLote(deps,{ids:b.ids,acao:b.acao,perfil,now})];
      if(p.endsWith('/providencias/desfazer'))return[200,await Tratamento.reabrirLote(deps,{ids:b.ids,perfil,now})];
      if(p.endsWith('/providencias/dia'))return[200,await Tratamento.anotarDia(deps,{ids:b.ids,data:b.data,hora:b.hora,local:b.local,perfil,now})];
      if(p.endsWith('/providencias/avisado'))return[200,await Tratamento.marcarAvisado(deps,{ids:b.ids,desfazer:b.desfazer===true,perfil,now})];
      if(p==='/api/escritorio/carteira/diario')return[200,b.acao==='desfazer'?await Carteira.desfazerFichas(deps,{perfil,now}):b.acao==='confirmar_nome'?await Carteira.decidirNome(deps,{cnjs:b.cnjs,decisao:b.decisao,perfil,now}):b.acao==='nome'?await Carteira.informarNome(deps,{cnj:b.cnj,nome:b.nome,perfil,now}):await Carteira.criarFichas(deps,{cnjs:b.cnjs||null,perfil,now})];
      if(p==='/api/contatos'&&metodo==='POST')return[200,{ok:true,contatos:await Contatos.salvar(records,b,{por:perfil})}];
      if(p==='/api/escritorio/prazos/cunhar'){const r=rows.find(x=>x.djen_id===String(b.djen_id));if(r)r.prazo_cunhado=true,r.status='casada';return[200,{ok:true}]}
      return[404,{error:'Rota não encontrada'}];
    }catch(e){return[e.status||422,{error:e.message}]}
  }
  // Confirmadas e tratadas saem da conta, como no servidor.
  const pendentes=()=>rows.filter(r=>r.prazo_cunhado!==true&&!reg.get(Tratamento.KEY)?.itens?.[r.djen_id]).length;
  return{responder,deps,rows,reg,inventado,pendentes,meu:(p,b)=>PREFIXOS.some(x=>p===x||p.startsWith(x+'/'))||(p==='/api/contatos'&&!!b?.nome)||(p==='/api/escritorio/prazos/cunhar'&&rows.some(r=>r.djen_id===String(b?.djen_id)))};
}
module.exports={novoDiario,gerar,cnj,mascara};
