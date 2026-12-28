'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const A=require('../lib/aviso-email-tribunal'),F=require('../lib/intimacoes-de-fora');
const N1='0000001-11.2026.8.13.0704',N2='0000002-22.2026.8.13.0704',D=s=>s.replace(/\D/g,'');
const PASSA='mx.google.com; dkim=pass header.i=@tjmg.jus.br header.s=x header.b=y; spf=pass (google.com: domain of z@aws.tjmg.jus.br designates 1.2.3.4) smtp.mailfrom=z@aws.tjmg.jus.br; dmarc=pass (p=QUARANTINE sp=NONE dis=NONE) header.from=tjmg.jus.br';
// Mesma forma dos e-mails reais do eproc/TJMG: HTML em iso-8859-1, base64, assunto em RFC 2047.
function carta({de='noreply@tjmg.jus.br',auth=[PASSA],html='',assunto='Aviso de prazo',tipo='text/html; charset=iso-8859-1',corpo=null,data='Wed, 9 Dec 2026 02:08:07 +0000'}={}){
  const h=['Delivered-To: caixa@exemplo.com',...auth.map(a=>'Authentication-Results: '+a.replace(/; /g,';\r\n       ')),'Date: '+data,'To: caixa@exemplo.com',...[].concat(de).map(x=>'From: '+x),
    'Subject: =?iso-8859-1?Q?'+Buffer.from(assunto,'latin1').toString('latin1').replace(/[^A-Za-z0-9 ]/g,c=>'='+c.charCodeAt(0).toString(16).toUpperCase().padStart(2,'0')).replace(/ /g,'_')+'?='];
  if(corpo!=null)h.push(corpo);else h.push('Content-Type: '+tipo,'Content-Transfer-Encoding: base64','',Buffer.from(html,'latin1').toString('base64').replace(/(.{76})/g,'$1\r\n'));
  return Buffer.from(h.join('\r\n'),'latin1').toString('base64url');
}
const aviso='Intimação eletrônica<br>Processo: '+N1+'<br>Prazo final: 25/01/2027<br><a href="https://eproc1g.tjmg.jus.br/x?chave=SEGREDO">clique aqui</a> ou https://eproc1g.tjmg.jus.br/x?chave=SEGREDO';

test('aviso do tribunal vira item, com o dia de São Paulo e sem nenhum link',()=>{
  const r=A.ler({id:'m1',raw:carta({html:aviso,assunto:'Intimação'})});
  assert.equal(r.situacao,'lido');const i=r.itens[0];
  assert.equal(i.cnj,D(N1));assert.equal(i.prazo_final,'2027-01-25');assert.equal(i.tribunal,'TJMG');
  assert.equal(i.avisada_em,'2026-12-08');
  assert.match(i.texto,/^Intimação\n/);assert.doesNotMatch(JSON.stringify(r),/SEGREDO|https?:/);
});
test('endereço parecido, nome falso e domínio de fora não entram',()=>{
  for(const de of ['noreply@tjmg.jus.br.golpe.com','noreply@golpe-tjmg.jus.br','"noreply@tjmg.jus.br" <x@golpe.com>','TJMG <x@tjmg.com.br>'])
    assert.notEqual(A.ler({id:'m',raw:carta({de,html:aviso})}).situacao,'lido',de);
});
test('tribunal que não está na lista é anotado como recusado, não some',()=>{
  const r=A.ler({id:'m',raw:carta({de:'push@trt3.jus.br',html:aviso})});assert.equal(r.situacao,'recusado');assert.equal(r.motivo,'tribunal fora da lista do LEX');
});
test('sem confirmação da origem é recusado, mesmo com o endereço certo',()=>{
  const nega=[[],['mx.google.com; dkim=none; spf=pass smtp.mailfrom=x@golpe.com; dmarc=none header.from=tjmg.jus.br'],
    ['mx.google.com; dkim=pass header.i=@golpe.com; dmarc=none header.from=tjmg.jus.br'],
    ['mx.google.com; dkim=pass header.i=@tjmg.jus.br; dmarc=fail header.from=tjmg.jus.br'],
    ['outro.com; dmarc=pass header.from=tjmg.jus.br'],
    ['mx.google.com; dkim=none; spf=pass (dmarc=pass header.from=tjmg.jus.br; dkim=pass header.i=@tjmg.jus.br) smtp.mailfrom=x@golpe.com']];
  for(const auth of nega)assert.equal(A.ler({id:'m',raw:carta({auth,html:aviso})}).situacao,'recusado',String(auth));
});
test('resultado forjado mais abaixo não vale; só o primeiro, que é do Gmail',()=>{
  assert.equal(A.ler({id:'m',raw:carta({auth:['mx.google.com; dkim=none; dmarc=none header.from=tjmg.jus.br',PASSA],html:aviso})}).situacao,'recusado');
});
test('dois remetentes na mesma mensagem: recusado',()=>{
  assert.equal(A.ler({id:'m',raw:carta({de:['x@golpe.com','noreply@tjmg.jus.br'],html:aviso})}).situacao,'recusado');
});
test('tribunal sem DMARC entra pela assinatura do próprio domínio',()=>{
  const auth=['mx.google.com; dkim=pass header.i=@jfes.jus.br; dmarc=none header.from=apps.jfes.jus.br'];
  const r=A.ler({id:'m',raw:carta({de:'mail@apps.jfes.jus.br',auth,html:aviso})});
  assert.equal(r.situacao,'lido');assert.equal(r.tribunal,'TRF2');
});
test('alerta de senha ou de acesso não é guardado; aviso de processo que fala em senha é',()=>{
  const conta='Sua conta no sistema Eproc/TJMG foi acessada a partir de um novo dispositivo. Altere imediatamente a sua senha.';
  assert.deepEqual([A.ler({id:'m',raw:carta({html:conta})})].map(r=>[r.situacao,r.itens.length])[0],['conta',0]);
  assert.equal(A.ler({id:'m',raw:carta({html:aviso+' Altere a sua senha.'})}).situacao,'lido');
});
test('vários processos no mesmo e-mail: cada um com a data dele',()=>{
  const r=A.ler({id:'m',raw:carta({html:'Processo '+N1+'<br>Prazo final 25/01/2027<br>Processo '+N2+'<br>Data final: 10/02/2027'})});
  assert.deepEqual(r.itens.map(i=>[i.cnj,i.prazo_final]),[[D(N1),'2027-01-25'],[D(N2),'2027-02-10']]);
  assert.equal(new Set(r.itens.map(i=>i.id)).size,2);
});
test('duas datas ou nenhuma: não escolhe, manda conferir',()=>{
  const duas=A.ler({id:'m',raw:carta({html:'Processo '+N1+'<br>Prazo final 25/01/2027<br>Prazo final 28/01/2027'})}).itens;
  assert.equal(duas[0].prazo_final,null);
  assert.deepEqual(F.juntar([],duas).itens[0].conferir,['mais de uma data de prazo no e-mail']);
  const nenhuma=A.ler({id:'m',raw:carta({html:'Processo '+N1+' movimentado em 08/12/2026'})}).itens;
  assert.equal(nenhuma[0].prazo_final,null);assert.equal(F.juntar([],nenhuma).itens[0].conferir.length,1);
});
test('e-mail do tribunal sem número de processo não some',()=>{
  const r=A.ler({id:'m',raw:carta({html:'Há uma intimação em processo sob sigilo.'})});
  assert.equal(r.situacao,'lido');assert.deepEqual(F.juntar([],r.itens).itens[0].conferir,['falta número do processo']);
});
test('mensagem em partes: lê o texto e ignora o anexo',()=>{
  const corpo=['Content-Type: multipart/mixed; boundary="B1"','','--B1','Content-Type: multipart/alternative; boundary="B2"','','--B2','Content-Type: text/plain; charset=utf-8','Content-Transfer-Encoding: quoted-printable','',
    'Processo '+N1+' Prazo final=3A 25/01/2027','--B2','Content-Type: text/html','','<p>Prazo final: 01/01/2030</p>','--B2--','--B1','Content-Type: text/plain','Content-Disposition: attachment; filename=a.txt','','Prazo final: 02/02/2031','--B1--',''].join('\r\n');
  assert.equal(A.ler({id:'m',raw:carta({corpo})}).itens[0].prazo_final,'2027-01-25');
});

function banco(ini={}){const v=structuredClone(ini);return{v,read:async k=>k in v?{value:structuredClone(v[k])}:null,change:async(k,f)=>{const n=await f(k in v?structuredClone(v[k]):null);if(n!==undefined)v[k]=n;return v[k]}}}
const LIGADO={LEX_INTIMACOES_DE_FORA:'1'};
test('desligado não lê nem altera a bandeja',async()=>{
  const b=banco({[A.ENTRADA]:{itens:[{id:'m1',raw:carta({html:aviso})}]}}),antes=structuredClone(b.v);
  assert.deepEqual(await A.processarEntrada({records:b,env:{}}),{ligado:false});assert.deepEqual(b.v,antes);
});
test('ligado: guarda o aviso sem CPF, anota o recusado, esvazia a bandeja e não repete',async()=>{
  const m={id:'m1',raw:carta({html:aviso+'<br>CPF 123.456.789-09'})},falso={id:'m2',raw:carta({auth:[],html:aviso})};
  const b=banco({[A.ENTRADA]:{itens:[m,falso]}});
  const r=await A.processarEntrada({records:b,env:LIGADO});
  assert.equal(r.novos,1);assert.equal(r.recusados.length,1);assert.deepEqual(b.v[A.ENTRADA].itens,[]);
  assert.doesNotMatch(JSON.stringify(b.v),/123\.456|SEGREDO/);assert.equal(b.v[A.GUARDADOS].itens[0].raw,undefined);
  b.v[A.ENTRADA].itens=[m];
  assert.equal((await A.processarEntrada({records:b,env:LIGADO})).novos,0);assert.equal(b.v[A.GUARDADOS].itens.length,1);
});
test('se a gravação falhar, a bandeja continua cheia; o que chegou durante a leitura também fica',async()=>{
  const m={id:'m1',raw:carta({html:aviso})},b=banco({[A.ENTRADA]:{itens:[m]}}),change=b.change;
  b.change=async()=>{throw new Error('fora do ar')};
  await assert.rejects(A.processarEntrada({records:b,env:LIGADO}));assert.equal(b.v[A.ENTRADA].itens.length,1);
  b.change=async(k,f)=>{if(k===A.GUARDADOS)b.v[A.ENTRADA].itens.push({id:'m9',raw:carta({html:aviso})});return change(k,f)};
  await A.processarEntrada({records:b,env:LIGADO});assert.deepEqual(b.v[A.ENTRADA].itens.map(x=>x.id),['m9']);
});
