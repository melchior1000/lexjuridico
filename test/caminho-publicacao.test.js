'use strict';
// "Onde parou a publicação do processo X?" Dados inventados.
const test=require('node:test'),assert=require('node:assert/strict');
const {caminho,mensagem}=require('../lib/caminho-publicacao'),{parseOfficeQuery}=require('../lib/office-queries'),{executeNaturalOfficeCommand}=require('../lib/office-routes');
const {KEY}=require('../lib/avisos-publicacao'),TRATAMENTO=require('../lib/djen-tratamento').KEY;
const CNJ='50012345620268130704',N='5001234-56.2026.8.13.0704',now=new Date('2026-12-29T15:00:00Z');
const noDiario=(id,data='2026-12-28')=>({id,data_disponibilizacao:data,tipoComunicacao:'Intimação',siglaTribunal:'TJMG',texto:'Intime-se.'});
const noBanco=(id,x={})=>({djen_id:String(id),status:'casada',cnj:CNJ,tribunal:'TJMG',tipo:'Intimação',data_disponibilizacao:'2026-12-28',importado_em:'2026-12-28T09:20:00Z',processo_id:'p1',texto:'Intime-se a parte.',...x});
function montar({diario=[],rows=[],avisos={},tratadas={},bancoFora=false,diarioFora=false,incompleta=false}={}){
  const gravou=[],caiu=()=>{throw new Error('banco indisponivel (402)')};
  return{gravou,deps:{
    sbReq:async(m,t,b,q)=>{if(m!=='GET')gravou.push(m);if(bancoFora)return{ok:false,status:402};assert.equal(q.cnj,'eq.'+CNJ);return{ok:true,status:200,body:rows}},
    records:{read:async k=>bancoFora?caiu():{value:k===KEY?{itens:avisos}:k===TRATAMENTO?{itens:tratadas}:null},change:async()=>{gravou.push('change')}},
    processStore:{read:async()=>bancoFora?caiu():{processes:[{id:'p1',nome:'Caso Modelo',numero:N}]}},
    porProcesso:async()=>{if(diarioFora)throw new Error('DJEN HTTP 503');return{items:diario,incompletas:incompleta?[{erro:'leitura incompleta'}]:[]}}
  }};
}
const ver=async o=>{const {deps,gravou}=montar(o),r=await caminho(deps,N,{now});assert.deepEqual(gravou,[],'só lê');return{r,texto:mensagem(r),parou:r.publicacoes.map(p=>p.parou)}};
const hora='2026-12-28T09:27:00Z';
test('cada publicação diz a primeira etapa que falta',async()=>{
  const {parou,texto}=await ver({diario:[1,2,3,4,5,6].map(i=>noDiario(i)),
    rows:[noBanco(2),noBanco(3),noBanco(4),noBanco(5),noBanco(6,{status:'ignorada'})],
    avisos:{3:{avisada:hora},4:{avisada:hora,aberta:hora},5:{avisada:hora,aberta:hora}},tratadas:{5:{acao:'sem_prazo',em:hora,por:'admin',nome:'Pessoa Modelo'}}});
  assert.deepEqual(parou,['lista',null,'conferencia','pessoa','aviso','leitura']);
  assert.match(texto,/6 publicações de 29\/11 a 29\/12, 5 ainda não chegaram ao fim/);assert.match(texto,/conferida em 28\/12 às 06:27 por Pessoa Modelo/);assert.match(texto,/Mais 1 na tela/);
});
test('o que está no Diário e não entrou no LEX aparece como parado na leitura',async()=>{
  const {texto}=await ver({diario:[noDiario(1)]});assert.match(texto,/PAROU NA LEITURA[\s\S]*Abra no tribunal hoje/);
});
test('sem nada nos dois lados, diz que conferiu os dois; com um deles fora, diz que não sabe',async()=>{
  assert.match((await ver()).texto,/nenhuma publicação .*nem no Diário nem no LEX\. Conferi os dois agora/);
  for(const o of[{diarioFora:true},{incompleta:true},{bancoFora:true},{bancoFora:true,diarioFora:true}]){
    const {texto}=await ver(o);assert.match(texto,/não sei dizer/);assert.match(texto,/Não consegui ler/);assert.doesNotMatch(texto,/nenhuma publicação/);
  }
  const {texto,parou}=await ver({bancoFora:true,diario:[noDiario(1)]});
  assert.deepEqual(parou,['desconhecida']);assert.match(texto,/não sei se entrou no LEX/);assert.doesNotMatch(texto,/PAROU|não tem ficha|402/);
});
test('a pergunta é entendida com o número do processo, e as outras continuam como eram',async()=>{
  for(const q of['Onde parou a publicação do processo '+N+'?','cadê a intimação do '+N,'não recebi a publicação do processo '+N])assert.equal(parseOfficeQuery(q)?.action,'publicacao_caminho',q);
  for(const q of['tem publicação nova?','como está o processo '+N,'onde parou a publicação?','cadastrar processo '+N])assert.notEqual(parseOfficeQuery(q)?.action,'publicacao_caminho',q);
  const r=await executeNaturalOfficeCommand({...montar({diario:[noDiario(1)]}).deps,log:()=>{}},{text:'onde parou a publicação do processo '+N,profile:'secretaria',now});
  assert.equal(r.command.action,'publicacao_caminho');assert.match(r.message,/PAROU NA LEITURA/);
});
