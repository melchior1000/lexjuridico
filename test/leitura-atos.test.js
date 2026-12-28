'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {interpretar}=require('../lib/leitura-atos');
const ler=texto=>interpretar({texto});
test('distingue o destinatário da OAB no rodapé',()=>{
 const r=ler('Vista à parte Embargada para responder ao recurso, no prazo legal Adv - Dr. A.');
 assert.match(r.destino,/embargada/i);assert.match(r.resumo,/responder/i);
 assert.ok(!r.fonte.includes('Dr.'));assert.match(r.prazo,/legal/);
});
test('recurso negado, sem inventar a posição do escritório',()=>{
 const r=ler('Por unanimidade, NEGAR PROVIMENTO ao recurso da parte autora.');
 assert.match(r.resumo,/negado/);assert.match(r.fonte,/autora/);
});
test('não inventa o conteúdo de ato sigiloso nem a data de vencimento',()=>{
 const r=ler('Processo sigiloso Para visualização do documento, consulte os autos digitais');
 assert.ok(r.restrita);assert.equal(r.fonte,'');assert.equal(r.prazo,'');
});
test('encontra a ordem depois do cabeçalho',()=>{
 const r=ler('Identificação. '.repeat(70)+'Intime-se a parte autora para juntar os documentos em 15 dias.');
 assert.match(r.fonte,/juntar/);assert.match(r.prazo,/15 dias/);
});
test('não inverte negação e distingue publicação do resultado',()=>{
 assert.doesNotMatch(ler('Não deve juntar documentos.').resumo,/anexar/i);
 assert.match(ler('Publicação de acórdão').resumo,/acórdão/);
});
test('ordem de retirar a marcação de sigilo não oculta uma publicação pública',()=>{
 assert.ok(!ler('Não havendo fundamento que justifique a tramitação do processo em sigilo, retire-se a marcação referente ao sigilo.').restrita);
 assert.ok(ler('Cabeçalho '.repeat(90)+'Processo sigiloso').restrita);
});
test('condição não é ordem incondicional',()=>{
 assert.ok(ler('Se interposto recurso, intime-se o recorrido para apresentar contrarrazões.').condicional);
});
const {createPublicacoes}=require('../lib/publicacoes-telegram');
const {fila,KEY}=require('../lib/fila-publicacoes');
function banco(){
 const dados=new Map();
 return {dados,read:async k=>dados.has(k)?{value:dados.get(k)}:null,change:async(k,f)=>{const v=f(dados.get(k));if(v)dados.set(k,v);return dados.get(k)}};
}
const agora=new Date('2026-12-27T22:00:00Z');
const vazio=async()=>({ok:true,status:200,body:[]});
test('112 resgatadas, sete restritas primeiro, falha e retomada sem duplicar sucessos',async()=>{
 const records=banco(),vistos=[],resgate=Array.from({length:112},(_,i)=>({id:String(i+1),sigilo:i>104}));
 const rodada=()=>fila({records,resgate,agora,sbReq:vazio,rows:[],desde:'2026-12-17',enviar:async(_,q)=>{
 const id=q.ids[0];if(id==='106'&&!vistos.length)return false;vistos.push(id);return true}});
 assert.equal((await rodada()).falhas,1);
 assert.ok(!records.dados.get(KEY).itens['106'].enviado);
 assert.ok(vistos.slice(0,6).every(id=>Number(id)>105));
 for(let i=0;i<12;i++)await rodada();
 assert.equal(vistos.length,112);assert.equal(new Set(vistos).size,112);
});
test('não envia para grupo, não expõe sigilo, entrega texto ao titular',async()=>{
 const records=banco(),cards=[];
 let original='Vista à parte embargada para responder ao recurso no prazo legal.';
 const sbReq=async(m,t,b,q)=>({ok:true,status:200,body:[{djen_id:'31',status:'casada',cnj:'50000011120268130704',data_disponibilizacao:'2026-12-11',tribunal:'TJMG',tipo:'Intimação',texto:'Vista à parte embargada.',original}]});
 const p=createPublicacoes({records,sbReq,executar:async()=>{},perguntar:async(c,q)=>{cards.push(q);return{enviada:true}}});
 const enviar=chatId=>p.avisar({chatId,tipoChat:'private'},'',{individual:true,todas:['31']});
 assert.equal(await enviar('-123'),false);
 assert.equal(await enviar('123'),true);assert.ok(cards[0].texto.includes(original));
 original='Processo sigiloso Para visualização do documento, consulte os autos digitais';
 await enviar('123');assert.match(cards[1].texto,/SIGILO/);assert.doesNotMatch(cards[1].texto,/5000001|embargada/);
 assert.ok(!cards[1].opcoes.some(o=>o.v==='texto'||o.v==='confirmar'));
});
test('um lote antigo não ocupa as vagas das publicações novas',async()=>{
 const records=banco(),vistos=[];
 const resgate=Array.from({length:55},(_,i)=>({id:String(i+1)}));
 await fila({records,agora,sbReq:vazio,resgate,rows:[{djen_id:'999',status:'casada',texto:'Texto normal'}],desde:'2026-12-17',enviar:async(_,q)=>{vistos.push(q.ids[0]);return true}});
 assert.ok(vistos.includes('999'));assert.equal(vistos.length,12);
});
test('migração preserva recibo próprio do fluxo anterior e entrega o que só teve resumo',async()=>{
 const records=banco(),vistos=[];
 records.dados.set('lex_avisos_publicacao',{itens:{1:{propria:agora.toISOString()},2:{avisada:agora.toISOString()}}});
 await fila({records,agora,sbReq:vazio,resgate:[{id:'1'},{id:'2'}],rows:[],desde:'2026-12-17',enviar:async(_,q)=>{vistos.push(q.ids[0]);return true}});
 assert.deepEqual(vistos,['2']);
});
