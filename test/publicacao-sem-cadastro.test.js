'use strict';
// Quase tudo o que a OAB recebe é de processo ainda não cadastrado: a publicação tem que mostrar
// prazo, audiência, perícia e sessão do mesmo jeito. Dados inventados.
const test=require('node:test');
const assert=require('node:assert/strict');
const D=require('../lib/deadline-suggestion');
const Djen=require('../lib/djen');
const T=require('../lib/djen-tratamento');
const {decodificarHtml}=require('../lib/texto-html');

const base={cnj:'10000017320268130001',tribunal:'TRF6',tipo:'Intimação',processo_id:null,prazo_cunhado:false,prazo_sugestao:null,motivo_cancelamento:null,numero_oab:'100001',uf_oab:'MG',data_publicacao:null,advogados:[]};
const lista=async(rows,now='2026-12-27T15:00:00Z',itens={})=>{let gravou=0;
  const r=await T.listarPendentes({sbReq:async(m)=>{if(m!=='GET')gravou++;return{ok:true,status:200,body:rows}},records:{read:async()=>({value:{itens}})},processStore:{read:async()=>({processes:[]})}},{now:new Date(now)});
  assert.equal(gravou,0,'listar não grava nada');return r};
const pub=(id,texto,mais={})=>({...base,djen_id:id,status:'orfa',data_disponibilizacao:'2026-12-16',texto,...mais});

test('códigos de letra viram letra; o que não é código fica; marca escondida não volta',()=>{
  assert.equal(decodificarHtml('audi&ecirc;ncia, inclu&iacute;do, decis&atilde;o, &sect; 1&ordm;, a&#231;&atilde;o &#xE9;'),'audiência, incluído, decisão, § 1º, ação é');
  assert.equal(decodificarHtml('A & B &naoexiste; R&D'),'A & B &naoexiste; R&D');
  assert.equal(decodificarHtml('&#0;&#xD800;'),'  ');
  assert.equal(Djen.sanitizeText('<p>audi&ecirc;ncia</p>&lt;script&gt;x()&lt;/script&gt; fim'),'audiência fim');
  assert.equal(Djen.sanitizeText('valor &lt; 10 dias'),'valor < 10 dias');
});

test('audiência com letra em código, perícia com ponto na data e sessão por "Data:" são avisadas com o dia',()=>{
  const ver=t=>{const a=D.alertasDePrazo(D.cleanText(t),{desde:'2026-12-01'}).find(x=>x.alerta==='ato_com_data');return a&&a.data};
  assert.equal(ver('o processo foi inclu&iacute;do na pauta de audi&ecirc;ncia do dia 11/02/2027 14:30:00'),'2027-02-11');
  assert.equal(ver('Incluo o processo na pauta de PERÍCIA MÉDICA do dia 07.01.2027 às 11h12min'),'2027-01-07');
  assert.equal(ver('Sessão de Julgamento Data: 22/01/2027 a 29-01-2027 Horário: 00:00'),'2027-01-22');
  assert.equal(ver('o benefício cessa em 15/03/2027'),undefined);
  assert.equal(ver('Nº 6000001-12.2026.4.06.3800'),undefined,'número de processo não é data');
});

test('processo não cadastrado ganha prazo proposto e data marcada, e a lista começa pelo que vence antes',async()=>{
  const r=await lista([
    pub('sem','Juntada de documento para ciência.'),
    pub('d15','Intime-se a parte autora para se manifestar no prazo de 15 (quinze) dias.'),
    pub('d5','Prazo: 5 dias. Manifeste-se a parte autora no prazo de 5 (cinco) dias.'),
    pub('per','Fica designada perícia médica para o dia 07.01.2027 às 11h12min.'),
    pub('dois','Diga o autor em 5 dias e o réu em 15 dias.')
  ]);
  const i=Object.fromEntries(r.pendentes.map(x=>[x.djen_id,x]));
  // Disponibilizada 16/12, publicada 17/12; a contagem para em 20/12 e volta em 21/01 (CPC, art. 220).
  assert.equal(i.d5.dias_prazo,5);assert.equal(i.d5.prazo_proposto,'2027-01-26','o mesmo prazo escrito duas vezes é um só');
  assert.equal(i.d15.dias_prazo,15);assert.ok(i.d15.prazo_proposto>i.d5.prazo_proposto);
  assert.equal(i.per.data_marcada,'2027-01-07');assert.match(i.per.alerta_texto,/07\/01\/2027/);
  assert.equal(i.dois.prazo_proposto,null);assert.deepEqual(i.dois.prazos_no_texto,[5,15],'com dois prazos o LEX não escolhe');
  assert.equal(i.sem.urgente,false);assert.equal(i.dois.urgente,true);
  const ordem=r.pendentes.map(x=>x.djen_id);
  assert.ok(ordem.indexOf('per')<ordem.indexOf('d5')&&ordem.indexOf('d5')<ordem.indexOf('d15')&&ordem.indexOf('d15')<ordem.indexOf('sem'),ordem.join());
});

test('proposta gravada e publicação já tratada ficam como estão; prazo passado aparece como urgente',async()=>{
  const gravada={status:'proposta_calculada',dias:8,regime:'clt',due_at_proposto:'2027-02-01',source_hash:'x',candidates:[]};
  const r=await lista([pub('g','no prazo de 5 (cinco) dias',{prazo_sugestao:gravada}),pub('v','no prazo de 5 (cinco) dias',{data_disponibilizacao:'2026-11-26'}),pub('t','no prazo de 5 (cinco) dias')],undefined,{t:{descricao:'Não é nosso',em:'2026-12-27'}});
  const i=Object.fromEntries(r.pendentes.map(x=>[x.djen_id,x]));
  assert.equal(i.g.prazo_proposto,'2027-02-01');assert.equal(i.v.urgente,true);assert.ok(i.v.dias_ate_prazo_proposto<0);
  assert.equal(i.t,undefined);assert.equal(r.tratadas_recentes.length,1);
});

test('sem IA, só se propõe data em matéria cível: penal, eleitoral e prazo que depende de outro ato ficam sem data',async()=>{
  const r=await lista([
    pub('jef','Juizado Especial Cível e Criminal Adjunto. Intime-se a parte autora para se manifestar em 10 (dez) dias.'),
    pub('tj','Fica a parte exequente intimada para se manifestar no prazo de 15 dias.',{tribunal:'TJMG'}),
    pub('penal','Ação penal. Intime-se a defesa para apresentar razões no prazo de 8 (oito) dias.',{tribunal:'TJMG'}),
    pub('tre','Intime-se para se manifestar no prazo de 3 (três) dias.',{tribunal:'TREMG'}),
    pub('laudo','Após a juntada do laudo, intime-se a parte autora para se manifestar no prazo de 5 (cinco) dias.'),
    pub('ja','Tendo em vista a juntada do laudo, intime-se a parte autora para se manifestar no prazo de 5 (cinco) dias.'),
    pub('dcb','Implantado o benefício. A cessação será fixada em 120 dias a contar da implantação.'),
    pub('temp','Os embargos foram opostos dentro do prazo de cinco dias úteis. Rejeito.'),
    pub('sessao','Pedido de sustentação oral até 2 (dois) dias úteis antes da sessão.')
  ]);
  const i=Object.fromEntries(r.pendentes.map(x=>[x.djen_id,x]));
  for(const k of ['dcb','temp','sessao'])assert.equal(i[k].prazo_proposto,null,k);
  assert.ok(i.jef.prazo_proposto);assert.ok(i.tj.prazo_proposto);assert.ok(i.ja.prazo_proposto);
  assert.equal(i.penal.prazo_proposto,null);assert.equal(i.tre.prazo_proposto,null);
  assert.equal(i.laudo.prazo_proposto,null);assert.equal(i.laudo.depende_de_outro_ato,true);assert.equal(i.laudo.urgente,false);
  assert.deepEqual(i.laudo.prazos_no_texto,[5]);
});

test('na tela: os prazos do texto, o que depende de outro ato e a conta à mão para processo não cadastrado',()=>{
  const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
  const V2=fs.readFileSync(path.join(__dirname,'..','office-ui-v2.js'),'utf8');
  const i=V2.indexOf('function diarioData('),j=V2.indexOf('// Publicações: tudo o que saiu no Diário');
  const ctx={esc:s=>String(s??'').replace(/</g,'&lt;'),pubFiltro:'',document:{querySelector:()=>null}};vm.createContext(ctx);
  vm.runInContext(V2.slice(i,j)+';globalThis.card=diarioCard;',ctx);
  const p={djen_id:'111',situacao:'processo_nao_cadastrado',texto:'texto',advogados:[],prazos_no_texto:[]};
  assert.match(ctx.card({...p,prazos_no_texto:[5,15]}),/O texto fala em 5 e 15 dias\. Leia e veja qual é o seu/);
  assert.match(ctx.card({...p,prazos_no_texto:[5],depende_de_outro_ato:true}),/Parece começar só depois de outro ato/);
  const h=ctx.card({...p,prazo_proposto:'2027-01-26',dias_prazo:5,regime:'cpc',dias_ate_prazo_proposto:30});
  assert.match(h,/vence em/);assert.match(h,/Proposta do LEX\. Confira no texto/);assert.match(h,/Ver a conta/);assert.match(h,/Cadastrar processo/);
});
