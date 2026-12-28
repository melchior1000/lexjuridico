'use strict';
// "Esqueceu a senha?" de verdade: código de uso único pelo e-mail, senha nova na tela.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createRecuperacaoSenha,MSG_PEDIDO}=require('../lib/recuperar-senha');
const {createUserStore,senhaForte,conferirSenha}=require('../lib/lex-users');
const src=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8');
const tela=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');

function montar(extra={}){
  let t=1_000_000;const enviados=[];const aplicados=[];
  const contas={'ana@ex.com':{chave:'conta:1',tipo:'conta',id:'1',email:'ana@ex.com'}};
  const rec=createRecuperacaoSenha({
    now:()=>t,
    gerarCodigo:()=>'123456',
    senhaForte,
    localizar:async a=>a.perfil==='admin'?{chave:'perfil:admin',tipo:'perfil',perfil:'admin',email:'adm@ex.com'}:(contas[a.email]||null),
    aplicar:async(d,s)=>{aplicados.push([d.chave,s])},
    enviarEmail:async m=>{enviados.push(m);return true},
    ...extra
  });
  return{rec,enviados,aplicados,avancar:ms=>{t+=ms},agora:()=>t};
}

test('pedido manda o código só para o e-mail cadastrado; e-mail desconhecido recebe a mesma resposta',async()=>{
  const m=montar();
  assert.deepEqual(await m.rec.pedir({email:'ana@ex.com'}),{ok:true,msg:MSG_PEDIDO});
  assert.equal(m.enviados.length,1);
  assert.equal(m.enviados[0].para,'ana@ex.com');
  assert.equal(m.enviados[0].codigo,'123456');
  assert.equal(m.enviados[0].minutos,15);
  assert.deepEqual(await m.rec.pedir({email:'ninguem@ex.com'}),{ok:true,msg:MSG_PEDIDO});
  assert.equal(m.enviados.length,1,'nada é enviado para e-mail sem conta');
});

test('código certo grava a senha nova e só vale uma vez',async()=>{
  const m=montar();
  await m.rec.pedir({email:'ana@ex.com'});
  assert.deepEqual(await m.rec.redefinir({email:'ana@ex.com'},'123456','NovaSenha123'),{ok:true,tipo:'conta'});
  assert.deepEqual(m.aplicados,[['conta:1','NovaSenha123']]);
  await assert.rejects(()=>m.rec.redefinir({email:'ana@ex.com'},'123456','OutraSenha123'),/inválido ou vencido/);
});

test('o Administrador recupera pelo e-mail de recuperação',async()=>{
  const m=montar();
  await m.rec.pedir({perfil:'admin'});
  assert.equal(m.enviados[0].para,'adm@ex.com');
  const r=await m.rec.redefinir({perfil:'admin'},'123 456','NovaSenha123');
  assert.equal(r.tipo,'perfil');
  assert.deepEqual(m.aplicados,[['perfil:admin','NovaSenha123']]);
});

test('código vencido não vale',async()=>{
  const m=montar();
  await m.rec.pedir({email:'ana@ex.com'});
  m.avancar(15*60*1000+1);
  await assert.rejects(()=>m.rec.redefinir({email:'ana@ex.com'},'123456','NovaSenha123'),e=>e.status===400&&/vencido/.test(e.message));
  assert.equal(m.aplicados.length,0);
});

test('5 códigos errados bloqueiam o código',async()=>{
  const m=montar();
  await m.rec.pedir({email:'ana@ex.com'});
  for(let i=0;i<4;i++) await assert.rejects(()=>m.rec.redefinir({email:'ana@ex.com'},'000000','NovaSenha123'),/incorreto/);
  await assert.rejects(()=>m.rec.redefinir({email:'ana@ex.com'},'000000','NovaSenha123'),e=>e.status===429);
  await assert.rejects(()=>m.rec.redefinir({email:'ana@ex.com'},'123456','NovaSenha123'),/inválido ou vencido/,'depois do bloqueio nem o certo vale');
  assert.equal(m.aplicados.length,0);
});

test('senha fraca é recusada sem gastar o código',async()=>{
  const m=montar();
  await m.rec.pedir({email:'ana@ex.com'});
  await assert.rejects(()=>m.rec.redefinir({email:'ana@ex.com'},'123456','curta'),/8 caracteres/);
  await assert.rejects(()=>m.rec.redefinir({email:'ana@ex.com'},'123456','somenteletras'),/letras e números/);
  await m.rec.redefinir({email:'ana@ex.com'},'123456','NovaSenha123');
  assert.equal(m.aplicados.length,1);
});

test('sem envio de e-mail configurado: 503 igual para todos (não revela se a conta existe)',async()=>{
  const m=montar({emailConfigurado:()=>false});
  await assert.rejects(()=>m.rec.pedir({email:'ana@ex.com'}),e=>e.status===503);
  await assert.rejects(()=>m.rec.pedir({email:'ninguem@ex.com'}),e=>e.status===503);
  assert.equal(m.enviados.length,0);
});

// Pedido por e-mail: a falha não muda a resposta (sem enumeração; fica no console).
// Pedido do perfil Administrador: a falha aparece (502), não há o que descobrir.
test('falha no envio do e-mail: mesma resposta por e-mail, 502 pelo perfil, e nenhum código fica valendo',async()=>{
  const m=montar({enviarEmail:async()=>{throw new Error('smtp fora')},log:()=>{}});
  assert.deepEqual(await m.rec.pedir({email:'ana@ex.com'}),{ok:true,msg:MSG_PEDIDO});
  await assert.rejects(()=>m.rec.pedir({perfil:'admin'}),e=>e.status===502);
  await assert.rejects(()=>m.rec.redefinir({email:'ana@ex.com'},'123456','NovaSenha123'),/inválido ou vencido/);
});

test('limite de pedidos: 1 por minuto e 5 por hora (por e-mail, sem mudar a resposta; pelo perfil, 429)',async()=>{
  const m=montar({log:()=>{}});
  await m.rec.pedir({email:'ana@ex.com'});
  assert.deepEqual(await m.rec.pedir({email:'ana@ex.com'}),{ok:true,msg:MSG_PEDIDO});
  assert.equal(m.enviados.length,1,'o segundo pedido no mesmo minuto não envia');
  for(let i=0;i<4;i++){m.avancar(61*1000);await m.rec.pedir({email:'ana@ex.com'})}
  m.avancar(61*1000);
  assert.deepEqual(await m.rec.pedir({email:'ana@ex.com'}),{ok:true,msg:MSG_PEDIDO});
  assert.equal(m.enviados.length,5,'no máximo 5 por hora');
  const a=montar();
  await a.rec.pedir({perfil:'admin'});
  await assert.rejects(()=>a.rec.pedir({perfil:'admin'}),e=>e.status===429);
  for(let i=0;i<4;i++){a.avancar(61*1000);await a.rec.pedir({perfil:'admin'})}
  a.avancar(61*1000);
  await assert.rejects(()=>a.rec.pedir({perfil:'admin'}),e=>e.status===429&&/1 hora/.test(e.message));
});

test('código novo anula o anterior',async()=>{
  let n=0;const m=montar({gerarCodigo:()=>(++n===1?'111111':'222222')});
  await m.rec.pedir({email:'ana@ex.com'});
  m.avancar(61*1000);
  await m.rec.pedir({email:'ana@ex.com'});
  await assert.rejects(()=>m.rec.redefinir({email:'ana@ex.com'},'111111','NovaSenha123'),/incorreto/);
  await m.rec.redefinir({email:'ana@ex.com'},'222222','NovaSenha123');
});

test('depois da troca, tokens antigos da conta caem; os novos valem',async()=>{
  const m=montar();
  const antes=m.agora()-1;
  await m.rec.pedir({email:'ana@ex.com'});
  await m.rec.redefinir({email:'ana@ex.com'},'123456','NovaSenha123');
  assert.equal(m.rec.barradoConta('1',antes),true);
  assert.equal(m.rec.barradoConta('1',m.agora()+1),false);
  assert.equal(m.rec.barradoConta('2',antes),false);
});

test('contas: busca a conta ativa pelo e-mail, sem diferenciar maiúsculas',async()=>{
  const loja=createUserStore({load:async()=>({lista:[]}),save:async()=>{}});
  const c=await loja.criar({nome:'Ana',email:'Ana@Ex.com',papel:'secretaria',senha:'Senha-forte-123'});
  assert.equal((await loja.buscarAtivaPorEmail(' ANA@ex.com ')).id,c.id);
  assert.equal(await loja.buscarAtivaPorEmail('x@ex.com'),null);
  await loja.desativar(c.id);
  assert.equal(await loja.buscarAtivaPorEmail('ana@ex.com'),null,'conta desativada não recupera');
});

test('bot.js: rotas públicas, validarToken corta a conta e o Administrador usa o e-mail de recuperação',()=>{
  assert.match(src,/'\/api\/senha\/esqueci', '\/api\/senha\/redefinir'\]\);/);
  const i=src.indexOf('function validarToken(token)');
  const corpo=src.slice(i,src.indexOf('\n}\n',i));
  assert.match(corpo,/recuperacao\.barradoConta\(u, ts\)/);
  assert.match(src,/\(await _emailAdminLex\(\)\) \|\| String\(process\.env\.LEX_EMAIL_BACKUP/);
  assert.match(src,/revogarSessoesDaContaLex\(destino\.id\)/);
  assert.match(src,/revogarSessoesDoPerfilLex\(destino\.perfil\)/);
});

test('tela: Esqueceu a senha abre a recuperação; troca de senha pede 8 caracteres; entrada explica o e-mail',()=>{
  assert.match(tela,/function resetSenhasPadrao\(\)\{ abrirEsqueciSenha\(\); \}/);
  assert.match(tela,/\/api\/senha\/esqueci/);
  assert.match(tela,/\/api\/senha\/redefinir/);
  assert.doesNotMatch(tela,/mínimo 6 caracteres/);
  assert.match(tela,/mínimo 8 caracteres/);
  assert.match(tela,/ou deixe vazio e escolha o perfil/);
  assert.match(tela,/id="login-modo-dica"/);
  assert.doesNotMatch(tela,/Para recuperar acesso, entre em contato com o Administrador/);
});

// Ponta a ponta no tratador real das rotas.
const {setup}=require('./runtime');
function appRecuperacao({smtp=true,salvarOk=true}={}){
  const emails=[];const salvas=[];
  const loja=createUserStore({load:async()=>({lista:[]}),save:async()=>{}});
  const app=setup({
    process:{env:smtp?{LEX_SMTP_HOST:'smtp.ex.com',LEX_SMTP_USER:'lex@ex.com',LEX_SMTP_PASS:'x',LEX_ADMIN_EMAIL:'adm@ex.com'}:{LEX_ADMIN_EMAIL:'adm@ex.com'}},
    nodemailer:{createTransport:()=>({sendMail:async m=>{emails.push(m)}})},
    createRecuperacaoSenha,LexUsers:require('../lib/lex-users'),equipeLex:Object.assign(loja,{perfilDesligado:()=>false}),
    createRevogacaoPorPerfil:require('../lib/revogacao-perfil').createRevogacaoPorPerfil,
    salvarSenhaSupabase:async(perfil,senha)=>{salvas.push({perfil,senha});return salvarOk},
    ipClienteLex:()=>'1.2.3.4'
  });
  return{app,emails,salvas,loja};
}
const codigoDo=m=>(/(\d{6})/.exec(m.text)||[])[1];

test('ponta a ponta: Administrador pede código, grava senha nova e a sessão antiga cai',async()=>{
  const {app,emails,salvas}=appRecuperacao();
  const antiga=app.token('admin');
  let r=await app.request('/api/senha/esqueci',null,{perfil:'admin'},'POST');
  assert.equal(r.status,200,r.body);
  assert.equal(emails.length,1);
  assert.equal(emails[0].to,'adm@ex.com');
  const codigo=codigoDo(emails[0]);
  assert.ok(codigo);
  await new Promise(res=>setTimeout(res,2));
  r=await app.request('/api/senha/redefinir',null,{perfil:'admin',codigo,novaSenha:'NovaSenha123'},'POST');
  assert.equal(r.status,200,r.body);
  assert.deepEqual(salvas,[{perfil:'admin',senha:'NovaSenha123'}]);
  assert.equal(app.context.validarToken(antiga),null,'sessão aberta com a senha antiga caiu');
});

test('ponta a ponta: conta individual recupera pelo próprio e-mail e entra com a senha nova',async()=>{
  const {app,emails,loja}=appRecuperacao();
  const c=await loja.criar({nome:'Ana',email:'ana@ex.com',papel:'secretaria',senha:'Senha-forte-123'});
  const antiga=app.context.gerarToken('secretaria',c.id);
  assert.equal(app.context.validarToken(antiga),'secretaria');
  let r=await app.request('/api/senha/esqueci',null,{email:'ana@ex.com'},'POST');
  assert.equal(r.status,200,r.body);
  await new Promise(res=>setTimeout(res,2));
  r=await app.request('/api/senha/redefinir',null,{email:'ana@ex.com',codigo:codigoDo(emails[0]),novaSenha:'NovaSenha123'},'POST');
  assert.equal(r.status,200,r.body);
  assert.ok(await loja.autenticar('ana@ex.com','NovaSenha123'),'entra com a senha nova');
  assert.equal(await loja.autenticar('ana@ex.com','Senha-forte-123'),null,'a antiga não vale mais');
  assert.equal(app.context.validarToken(antiga),null,'a sessão antiga caiu');
});

test('ponta a ponta: sem SMTP o pedido responde 503 com explicação; Secretária vai para o Administrador',async()=>{
  const {app}=appRecuperacao({smtp:false});
  let r=await app.request('/api/senha/esqueci',null,{perfil:'admin'},'POST');
  assert.equal(r.status,503);
  assert.match(JSON.parse(r.body).error,/não está configurado/);
  r=await app.request('/api/senha/esqueci',null,{perfil:'secretaria'},'POST');
  assert.equal(r.status,400);
  assert.match(JSON.parse(r.body).error,/Administrador/);
});

test('ponta a ponta: banco não grava a senha do Administrador, o código continua valendo',async()=>{
  const {app,emails}=appRecuperacao({salvarOk:false});
  await app.request('/api/senha/esqueci',null,{perfil:'admin'},'POST');
  const r=await app.request('/api/senha/redefinir',null,{perfil:'admin',codigo:codigoDo(emails[0]),novaSenha:'NovaSenha123'},'POST');
  assert.equal(r.status,502);
  assert.match(JSON.parse(r.body).error,/não foi trocada/);
});

test('a senha nova da conta fica guardada só como resumo (hash)',async()=>{
  const salvasLista=[];
  const loja2=createUserStore({load:async()=>({lista:[]}),save:async v=>{salvasLista.push(v)}});
  const c=await loja2.criar({nome:'Bia',email:'bia@ex.com',papel:'secretaria',senha:'Senha-forte-123'});
  await loja2.trocarSenha(c.id,'NovaSenha123');
  const gravada=salvasLista.at(-1).lista[0];
  assert.doesNotMatch(JSON.stringify(gravada),/NovaSenha123/);
  assert.ok(conferirSenha('NovaSenha123',gravada.senha_hash));
});
