'use strict';
// "Esqueceu a senha?" sem e-mail: código de recuperação mostrado uma vez.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createCodigoRecuperacao,gerarCodigo,embaralhar,confere,ALFABETO}=require('../lib/codigo-recuperacao');
const LexUsers=require('../lib/lex-users');
const {createUserStore,senhaForte}=LexUsers;
const src=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8');
const tela=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const ui=fs.readFileSync(path.join(__dirname,'..','office-ui-v2.js'),'utf8');

test('código: 12 caracteres sem letras ambíguas, conferido sem diferenciar maiúsculas e traços',()=>{
  const c=gerarCodigo();
  assert.match(c,/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  for(const ch of c.replace(/-/g,''))assert.ok(ALFABETO.includes(ch));
  assert.doesNotMatch(ALFABETO,/[01ILO]/);
  const guardado=embaralhar(c);
  assert.doesNotMatch(guardado,new RegExp(c.replace(/-/g,'')),'só o resumo fica guardado');
  assert.equal(confere(c.toLowerCase().replace(/-/g,' '),guardado),true);
  assert.equal(confere('AAAA-AAAA-AAAA',guardado),false);
  assert.notEqual(gerarCodigo(),gerarCodigo());
});

function montar(extra={}){
  let t=1_000_000;const resumos=new Map();const senhas=[];let n=0;
  const rec=createCodigoRecuperacao({
    now:()=>t,senhaForte,novoCodigo:()=>['AAAA-BBBB-CCCC','DDDD-EEEE-FFFF','GGGG-HHHH-JJJJ'][n++],
    localizar:async a=>a.perfil==='admin'?{chave:'perfil:admin',tipo:'perfil',perfil:'admin'}:(a.email==='ana@ex.com'?{chave:'conta:1',tipo:'conta',id:'1'}:null),
    lerResumo:async d=>resumos.get(d.chave)||null,
    gravarResumo:async(d,r)=>{resumos.set(d.chave,r)},
    aplicarSenha:async(d,s)=>{senhas.push([d.chave,s])},
    ...extra
  });
  return{rec,resumos,senhas,avancar:ms=>{t+=ms},agora:()=>t};
}

test('código certo cria a senha nova e troca o código (o usado deixa de valer)',async()=>{
  const m=montar();
  const c=await m.rec.emitir({chave:'conta:1',tipo:'conta',id:'1'});
  assert.equal(c,'AAAA-BBBB-CCCC');
  const r=await m.rec.recuperar({email:'ana@ex.com'},'aaaa bbbb cccc','NovaSenha123');
  assert.equal(r.codigoRecuperacao,'DDDD-EEEE-FFFF');
  assert.deepEqual(m.senhas,[['conta:1','NovaSenha123']]);
  await assert.rejects(()=>m.rec.recuperar({email:'ana@ex.com'},c,'OutraSenha123'),/incorreto/);
  await m.rec.recuperar({email:'ana@ex.com'},'DDDD-EEEE-FFFF','OutraSenha123');
});

test('Administrador recupera pelo próprio código',async()=>{
  const m=montar();
  const c=await m.rec.emitir({chave:'perfil:admin',tipo:'perfil',perfil:'admin'});
  const r=await m.rec.recuperar({perfil:'admin'},c,'NovaSenha123');
  assert.equal(r.tipo,'perfil');
  assert.deepEqual(m.senhas,[['perfil:admin','NovaSenha123']]);
});

test('mesma resposta para conta inexistente, sem código ou código errado',async()=>{
  const m=montar();
  await assert.rejects(()=>m.rec.recuperar({email:'x@ex.com'},'AAAA-BBBB-CCCC','NovaSenha123'),e=>e.status===400&&/incorreto/.test(e.message));
  await assert.rejects(()=>m.rec.recuperar({email:'ana@ex.com'},'AAAA-BBBB-CCCC','NovaSenha123'),e=>e.status===400&&/incorreto/.test(e.message));
  assert.equal(m.senhas.length,0);
});

test('5 códigos errados bloqueiam por 15 minutos, até com o código certo',async()=>{
  const m=montar();
  const c=await m.rec.emitir({chave:'conta:1',tipo:'conta',id:'1'});
  for(let i=0;i<5;i++)await assert.rejects(()=>m.rec.recuperar({email:'ana@ex.com'},'ZZZZ-ZZZZ-ZZZZ','NovaSenha123'),/incorreto/);
  await assert.rejects(()=>m.rec.recuperar({email:'ana@ex.com'},c,'NovaSenha123'),e=>e.status===429);
  m.avancar(15*60*1000+1);
  await m.rec.recuperar({email:'ana@ex.com'},c,'NovaSenha123');
  assert.equal(m.senhas.length,1);
});

test('senha fraca é recusada sem gastar o código nem contar erro',async()=>{
  const m=montar();
  const c=await m.rec.emitir({chave:'conta:1',tipo:'conta',id:'1'});
  for(let i=0;i<6;i++)await assert.rejects(()=>m.rec.recuperar({email:'ana@ex.com'},c,'curta'),/8 caracteres/);
  await assert.rejects(()=>m.rec.recuperar({email:'ana@ex.com'},c,'somenteletras'),/letras e números/);
  await m.rec.recuperar({email:'ana@ex.com'},c,'NovaSenha123');
});

test('banco não grava a senha: o código continua valendo',async()=>{
  let falha=true;
  const m=montar({aplicarSenha:async()=>{if(falha)throw Object.assign(new Error('banco'),{status:502})}});
  const c=await m.rec.emitir({chave:'conta:1',tipo:'conta',id:'1'});
  await assert.rejects(()=>m.rec.recuperar({email:'ana@ex.com'},c,'NovaSenha123'),e=>e.status===502);
  falha=false;
  await m.rec.recuperar({email:'ana@ex.com'},c,'NovaSenha123');
});

test('depois da recuperação, tokens antigos da conta caem; os novos valem',async()=>{
  const m=montar();
  const c=await m.rec.emitir({chave:'conta:1',tipo:'conta',id:'1'});
  const antes=m.agora()-1;
  await m.rec.recuperar({email:'ana@ex.com'},c,'NovaSenha123');
  assert.equal(m.rec.barradoConta('1',antes),true);
  assert.equal(m.rec.barradoConta('1',m.agora()+1),false);
  assert.equal(m.rec.barradoConta('2',antes),false);
});

test('contas: resumo do código fica na conta e some da visão pública',async()=>{
  const gravadas=[];
  const loja=createUserStore({load:async()=>({lista:[]}),save:async v=>{gravadas.push(v)}});
  const c=await loja.criar({nome:'Ana',email:'Ana@Ex.com',papel:'secretaria',senha:'Senha-forte-123'});
  assert.equal(await loja.resumoRecuperacao(c.id),null);
  await loja.definirResumoRecuperacao(c.id,'scrypt$sal$abc');
  assert.equal(await loja.resumoRecuperacao(c.id),'scrypt$sal$abc');
  assert.equal(gravadas.at(-1).lista[0].recuperacao_hash,'scrypt$sal$abc');
  assert.equal('recuperacao_hash' in (await loja.listar())[0],false);
  assert.equal((await loja.buscarAtivaPorEmail(' ANA@ex.com ')).id,c.id);
  await loja.desativar(c.id);
  assert.equal(await loja.buscarAtivaPorEmail('ana@ex.com'),null);
});

test('bot.js: rota pública só para recuperar; código novo e senha provisória exigem login',()=>{
  assert.match(src,/'\/api\/auth\/refresh',\n {4}'\/api\/senha\/recuperar'\]\);/);
  assert.doesNotMatch(src,/'\/api\/senha\/novo-codigo'\]/);
  const i=src.indexOf('function validarToken(token)');
  assert.match(src.slice(i,src.indexOf('\n}\n',i)),/recuperacao\.barradoConta\(u, ts\)/);
  assert.match(src,/RECUPERACAO_'\+String\(perfil\)\.toUpperCase\(\)/);
  assert.doesNotMatch(src,/LEX_SMTP_FROM|recuperar-senha/,'nada de e-mail na recuperação');
});

test('tela: código mostrado uma vez com Copiar, não fica guardado no navegador, 8 caracteres, aviso do e-mail',()=>{
  assert.match(tela,/function mostrarCodigoRecuperacao\(codigo,opcoes=\{\}\)/);
  assert.match(tela,/navigator\.clipboard\.writeText/);
  assert.match(tela,/const codigoRecLogin=d\.codigoRecuperacao;delete d\.codigoRecuperacao;\n {4}_saveSess\(d\.token,d\.perfil,d\);/);
  assert.match(tela,/\/api\/senha\/recuperar/);
  assert.match(tela,/gerarNovoCodigoRecuperacao\(\)/);
  assert.doesNotMatch(tela,/mínimo 6 caracteres/);
  assert.match(tela,/mínimo 8 caracteres/);
  assert.match(tela,/deixe vazio para entrar como Administrador/);
  assert.doesNotMatch(tela,/Para recuperar acesso, entre em contato com o Administrador/);
  assert.match(ui,/lexEquipeSenhaProvisoria/);
  assert.match(ui,/\/api\/senha\/novo-codigo/);
});

// Ponta a ponta no tratador real das rotas.
const {setup}=require('./runtime');
function appCodigo({senhaAdmin='SenhaAntiga1',salvarOk=true}={}){
  const config=new Map();const salvas=[];
  let senhaAtualAdmin=senhaAdmin;
  const loja=createUserStore({load:async()=>({lista:[]}),save:async()=>{}});
  const sbReq=async(metodo,tabela,corpo,qs)=>{
    const chave=qs&&qs.chave?String(qs.chave).replace(/^eq\./,''):corpo&&corpo.chave;
    if(metodo==='GET')return{ok:true,status:200,body:config.has(chave)?[{id:1,chave,valor:config.get(chave)}]:[]};
    config.set(chave,corpo.valor);return{ok:true,status:201,body:[{id:1,chave,valor:corpo.valor}]};
  };
  const app=setup({
    sbReq,createCodigoRecuperacao,LexUsers,equipeLex:Object.assign(loja,{perfilDesligado:()=>false}),
    createRevogacaoPorPerfil:require('../lib/revogacao-perfil').createRevogacaoPorPerfil,
    salvarSenhaSupabase:async(perfil,senha)=>{salvas.push({perfil,senha});if(salvarOk)senhaAtualAdmin=senha;return salvarOk},
    obterSenhaValida:async()=>'x',conferirSenhaLex:s=>s===senhaAtualAdmin,senhaEhHashLex:()=>true,
    ipClienteLex:()=>'1.2.3.4'
  });
  return{app,config,salvas,loja};
}
const corpo=r=>JSON.parse(r.body);

test('ponta a ponta: Administrador entra, recebe o código uma vez, esquece a senha e cria outra',async()=>{
  const {app,config,salvas}=appCodigo();
  let r=await app.request('/api/login',null,{perfil:'admin',senha:'SenhaAntiga1'},'POST');
  assert.equal(r.status,200,r.body);
  const codigo=corpo(r).codigoRecuperacao;
  assert.match(codigo,/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.ok(config.get('RECUPERACAO_ADMIN').startsWith('scrypt$'));
  assert.doesNotMatch(config.get('RECUPERACAO_ADMIN'),new RegExp(codigo.replace(/-/g,'')));
  const sessao=corpo(r).token;
  r=await app.request('/api/login',null,{perfil:'admin',senha:'SenhaAntiga1'},'POST');
  assert.equal(corpo(r).codigoRecuperacao,undefined,'o código só aparece quando falta');
  await new Promise(res=>setTimeout(res,2));
  r=await app.request('/api/senha/recuperar',null,{perfil:'admin',codigo,novaSenha:'NovaSenha123'},'POST');
  assert.equal(r.status,200,r.body);
  assert.deepEqual(salvas,[{perfil:'admin',senha:'NovaSenha123'}]);
  assert.ok(corpo(r).codigoRecuperacao&&corpo(r).codigoRecuperacao!==codigo,'vem um código novo');
  assert.equal(app.context.validarToken(sessao),null,'a sessão antiga caiu');
  r=await app.request('/api/senha/recuperar',null,{perfil:'admin',codigo,novaSenha:'OutraSenha123'},'POST');
  assert.equal(r.status,400,'o código usado não vale de novo');
  r=await app.request('/api/login',null,{perfil:'admin',senha:'NovaSenha123'},'POST');
  assert.equal(r.status,200,'entra com a senha nova');
});

test('ponta a ponta: conta com e-mail recebe o código ao entrar e recupera a senha',async()=>{
  const {app,loja}=appCodigo();
  await loja.criar({nome:'Ana',email:'ana@ex.com',papel:'secretaria',senha:'Senha-forte-123'});
  let r=await app.request('/api/login',null,{email:'ana@ex.com',senha:'Senha-forte-123'},'POST');
  assert.equal(r.status,200,r.body);
  const codigo=corpo(r).codigoRecuperacao;assert.ok(codigo);
  const sessao=corpo(r).token;
  await new Promise(res=>setTimeout(res,2));
  r=await app.request('/api/senha/recuperar',null,{email:'ana@ex.com',codigo,novaSenha:'NovaSenha123'},'POST');
  assert.equal(r.status,200,r.body);
  assert.ok(await loja.autenticar('ana@ex.com','NovaSenha123'));
  assert.equal(await loja.autenticar('ana@ex.com','Senha-forte-123'),null);
  assert.equal(app.context.validarToken(sessao),null,'a sessão antiga caiu');
});

test('ponta a ponta: Administrador gera senha provisória para a conta; a sessão dela cai',async()=>{
  const {app,loja}=appCodigo();
  const c=await loja.criar({nome:'Ana',email:'ana@ex.com',papel:'secretaria',senha:'Senha-forte-123'});
  const sessaoAna=app.context.gerarToken('secretaria',c.id);
  app.context.global._sessaoAtividade.set(sessaoAna,Date.now());
  const r=await app.request('/api/equipe/senha-provisoria',app.token('admin'),{id:c.id},'POST');
  assert.equal(r.status,200,r.body);
  const provisoria=corpo(r).senhaProvisoria;
  assert.equal(provisoria.length,12);
  assert.equal(senhaForte(provisoria),null);
  assert.ok(await loja.autenticar('ana@ex.com',provisoria));
  assert.equal(app.context.validarToken(sessaoAna),null);
  const r2=await app.request('/api/equipe/senha-provisoria',app.token('secretaria'),{id:c.id},'POST');
  assert.equal(r2.status,403,'só quem gerencia a equipe gera senha provisória');
});

test('ponta a ponta: código novo para quem está dentro; Secretária vai para o Administrador',async()=>{
  const {app}=appCodigo();
  let r=await app.request('/api/senha/novo-codigo',app.token('admin'),{},'POST');
  assert.equal(r.status,200,r.body);
  assert.ok(corpo(r).codigoRecuperacao);
  r=await app.request('/api/senha/novo-codigo',null,{},'POST');
  assert.equal(r.status,401);
  r=await app.request('/api/senha/recuperar',null,{perfil:'secretaria',codigo:'X',novaSenha:'NovaSenha123'},'POST');
  assert.equal(r.status,400);
  assert.match(corpo(r).error,/Administrador/);
});
