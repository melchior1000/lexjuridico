'use strict';
// Código de 6 números pela Brevo (uma chave só) e e-mail do Administrador como login.
const test=require('node:test');
const assert=require('node:assert/strict');
const {setup}=require('./runtime');
const {createRecuperacaoSenha}=require('../lib/recuperar-senha');
const {createCodigoRecuperacao}=require('../lib/codigo-recuperacao');
const LexUsers=require('../lib/lex-users');
const {createUserStore}=LexUsers;

function montar({env={BREVO_API_KEY:'chave-teste'},adminEmail='dono@ex.com',brevoOk=true}={}){
  const config=new Map();if(adminEmail)config.set('ADMIN_EMAIL',adminEmail);
  const enviados=[];const chamadas=[];let senhaAdmin='SenhaAntiga1';
  const loja=createUserStore({load:async()=>({lista:[]}),save:async()=>{}});
  const sbReq=async(metodo,tabela,corpo,qs)=>{
    const chave=qs&&qs.chave?String(qs.chave).replace(/^eq\./,''):corpo&&corpo.chave;
    if(metodo==='GET')return{ok:true,status:200,body:config.has(chave)?[{id:1,chave,valor:config.get(chave)}]:[]};
    config.set(chave,corpo.valor);return{ok:true,status:201,body:[{id:1,chave,valor:corpo.valor}]};
  };
  const fetch=async(url,op={})=>{
    chamadas.push({url,headers:op.headers});
    if(url.endsWith('/v3/senders'))return{ok:true,status:200,json:async()=>({senders:[{email:'parado@ex.com',active:false},{email:'remetente@ex.com',active:true}]})};
    if(url.endsWith('/v3/account'))return{ok:true,status:200,json:async()=>({email:'conta-brevo@ex.com'})};
    if(url.endsWith('/v3/smtp/email')){enviados.push(JSON.parse(op.body));return{ok:brevoOk,status:brevoOk?201:401,json:async()=>({})}}
    throw new Error('url inesperada '+url);
  };
  const app=setup({
    process:{env},fetch,sbReq,nodemailer:null,
    createRecuperacaoSenha,createCodigoRecuperacao,LexUsers,equipeLex:Object.assign(loja,{perfilDesligado:()=>false}),
    createRevogacaoPorPerfil:require('../lib/revogacao-perfil').createRevogacaoPorPerfil,
    salvarSenhaSupabase:async(perfil,senha)=>{senhaAdmin=senha;return true},
    obterSenhaValida:async()=>'x',conferirSenhaLex:s=>s===senhaAdmin,senhaEhHashLex:()=>true,
    ipClienteLex:()=>'1.2.3.4',_registrarTempoUso:async()=>{}
  });
  return{app,config,enviados,chamadas,loja};
}
const corpo=r=>JSON.parse(r.body);
const codigoDe=m=>(/(\d{6})/.exec(m.textContent)||[])[1];

test('Brevo: o código vai pela API com a chave, do primeiro remetente ativo, para o e-mail do Administrador',async()=>{
  const {app,enviados,chamadas}=montar();
  const r=await app.request('/api/senha/esqueci',null,{perfil:'admin'},'POST');
  assert.equal(r.status,200,r.body);
  assert.equal(enviados.length,1);
  assert.deepEqual(enviados[0].to,[{email:'dono@ex.com'}]);
  assert.equal(enviados[0].sender.email,'remetente@ex.com');
  assert.match(codigoDe(enviados[0]),/^\d{6}$/);
  assert.equal(chamadas.find(c=>c.url.endsWith('/smtp/email')).headers['api-key'],'chave-teste');
});

test('sem e-mail do Administrador cadastrado, o código vai para o e-mail da conta Brevo',async()=>{
  const {app,enviados}=montar({adminEmail:''});
  const r=await app.request('/api/senha/esqueci',null,{perfil:'admin'},'POST');
  assert.equal(r.status,200,r.body);
  assert.deepEqual(enviados[0].to,[{email:'conta-brevo@ex.com'}]);
});

test('Brevo recusou: avisa que não conseguiu enviar',async()=>{
  const {app}=montar({brevoOk:false});
  const r=await app.request('/api/senha/esqueci',null,{perfil:'admin'},'POST');
  assert.equal(r.status,502);
  assert.match(corpo(r).error,/Não consegui enviar/);
});

test('sem chave nem SMTP: 503 com explicação',async()=>{
  const {app}=montar({env:{}});
  const r=await app.request('/api/senha/esqueci',null,{perfil:'admin'},'POST');
  assert.equal(r.status,503);
});

test('o Administrador entra com o próprio e-mail e a senha; e-mail errado ou senha errada não entram',async()=>{
  const {app}=montar();
  let r=await app.request('/api/login',null,{email:' Dono@Ex.com ',senha:'SenhaAntiga1'},'POST');
  assert.equal(r.status,200,r.body);
  assert.equal(corpo(r).perfil,'admin');
  assert.equal(app.context.validarToken(corpo(r).token),'admin');
  r=await app.request('/api/login',null,{email:'dono@ex.com',senha:'errada123'},'POST');
  assert.equal(r.status,401);
  r=await app.request('/api/login',null,{email:'outro@ex.com',senha:'SenhaAntiga1'},'POST');
  assert.equal(r.status,401);
});

test('Esqueceu a senha com o e-mail do Administrador: código no e-mail, senha nova, entra com ela',async()=>{
  const {app,enviados}=montar();
  const antiga=app.token('admin');
  let r=await app.request('/api/senha/esqueci',null,{email:'dono@ex.com'},'POST');
  assert.equal(r.status,200,r.body);
  assert.deepEqual(enviados[0].to,[{email:'dono@ex.com'}]);
  await new Promise(res=>setTimeout(res,2));
  r=await app.request('/api/senha/redefinir',null,{email:'dono@ex.com',codigo:codigoDe(enviados[0]),novaSenha:'NovaSenha123'},'POST');
  assert.equal(r.status,200,r.body);
  assert.equal(app.context.validarToken(antiga),null,'a sessão antiga caiu');
  r=await app.request('/api/login',null,{email:'dono@ex.com',senha:'NovaSenha123'},'POST');
  assert.equal(r.status,200,'entra com a senha nova pelo e-mail');
});

test('e-mail desconhecido: mesma resposta, nada é enviado',async()=>{
  const {app,enviados}=montar();
  const r=await app.request('/api/senha/esqueci',null,{email:'ninguem@ex.com'},'POST');
  assert.equal(r.status,200);
  assert.equal(enviados.length,0);
});

test('só o Administrador lê e troca o próprio e-mail; e-mail de conta da equipe é recusado',async()=>{
  const {app,config,loja}=montar({adminEmail:''});
  let r=await app.request('/api/admin/email',app.token('secretaria'),{email:'x@ex.com'},'POST');
  assert.equal(r.status,403);
  r=await app.request('/api/admin/email',null,{email:'x@ex.com'},'POST');
  assert.equal(r.status,401);
  r=await app.request('/api/admin/email',app.token('admin'),{email:'Novo@Ex.com'},'POST');
  assert.equal(r.status,200,r.body);
  assert.equal(config.get('ADMIN_EMAIL'),'novo@ex.com');
  await loja.criar({nome:'Ana',email:'ana@ex.com',papel:'secretaria',senha:'Senha-forte-123'});
  r=await app.request('/api/admin/email',app.token('admin'),{email:'ana@ex.com'},'POST');
  assert.equal(r.status,400);
  r=await app.request('/api/admin/email',app.token('admin'),{email:'sem-arroba'},'POST');
  assert.equal(r.status,400);
});
