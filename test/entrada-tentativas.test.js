'use strict';
// Entrada: cinco erros travam só o aparelho que errou; acertar não gasta tentativa; a recusa fica no registro sem dado de ninguém.
const test=require('node:test');
const assert=require('node:assert/strict');
const {setup,source}=require('./runtime');
const vm=require('node:vm');
const limite=source.slice(source.indexOf('function _checkLoginRate('),source.indexOf('function gerarToken('));
function montar(env={RENDER:'true'}){
  const linhas=[],app=setup({process:{env},console:{log:(...a)=>linhas.push(a.join(' ')),warn(){},error(){}},
    obterSenhaValida:async()=>'certa',conferirSenhaLex:(a,b)=>a===b,senhaEhHashLex:()=>true,_codigoSeFaltarLex:async()=>null,
    equipeLex:{autenticar:async()=>null,buscarAtivaPorEmail:async()=>null,perfilDesligado:()=>false},_ehEmailAdminLex:async e=>e==='dono@ex.com'});
  app.context.global._loginAttempts=new Map();delete app.context._checkLoginRate;
  vm.runInContext(limite,app.context);
  const entrar=(senha,ip,outro={})=>app.request('/api/login',null,{email:'dono@ex.com',senha,...outro},'POST',{'cf-connecting-ip':ip,'x-forwarded-for':ip+', 172.70.0.9, 10.0.0.7'});
  return{app,entrar,linhas};
}
test('cinco senhas erradas travam aquele aparelho e não quem entra de outro lugar',async()=>{
  const {entrar,linhas}=montar();
  for(let i=0;i<5;i++)assert.equal((await entrar('errada','203.0.113.9')).status,401);
  assert.equal((await entrar('certa','203.0.113.9')).status,429,'a trava continua valendo até para a senha certa');
  assert.equal((await entrar('certa','198.51.100.4')).status,200,'os dois chegam pelo mesmo proxy de dentro, mas são pessoas diferentes');
  assert.equal(linhas.filter(l=>l.includes('[acesso] entrada recusada')).length,6);
  assert.doesNotMatch(linhas.join('\n'),/dono@|203\.0|errada/,'o registro não guarda e-mail, endereço nem senha');
});
test('entrar várias vezes com a senha certa nunca trava',async()=>{
  const {entrar}=montar();
  for(let i=0;i<12;i++)assert.equal((await entrar('certa','203.0.113.9')).status,200);
  for(let i=0;i<4;i++)await entrar('errada','203.0.113.9');
  assert.equal((await entrar('certa','203.0.113.9',{email:'',perfil:'admin'})).status,200,'o mesmo vale entrando pelo perfil');
  assert.equal((await entrar('errada','203.0.113.9')).status,401,'a conta recomeça');
});
test('fora do Render, cf-connecting-ip mandado por qualquer um não é aceito',()=>{
  const ip=env=>montar(env).app.context.ipClienteLex({headers:{'cf-connecting-ip':'6.6.6.6','x-forwarded-for':'1.1.1.1, 203.0.113.9'},socket:{}});
  assert.equal(ip({}),'203.0.113.9');assert.equal(ip({RENDER:'true',LEX_TRUSTED_PROXY_HOPS:'1'}),'203.0.113.9');
  assert.equal(ip({RENDER:'true'}),'6.6.6.6','no Render quem escreve esse valor é a Cloudflare');
});
const peloRepasse=(ip,cf='198.51.100.200')=>({'x-vercel-id':'gru1::abc','x-vercel-forwarded-for':ip,'cf-connecting-ip':cf,'x-forwarded-for':ip+', '+cf+', 10.0.0.7'});
test('pelo repasse, um aparelho que erra não trava o outro, e trocar o cabeçalho não dá tentativas sem fim',async()=>{
  const {app}=montar(),ir=(senha,h)=>app.request('/api/login',null,{email:'dono@ex.com',senha},'POST',h);
  for(let i=0;i<5;i++)assert.equal((await ir('errada',peloRepasse('203.0.113.9'))).status,401);
  assert.equal((await ir('certa',peloRepasse('203.0.113.9'))).status,429);
  assert.equal((await ir('certa',peloRepasse('198.51.100.4'))).status,200);
  for(let i=0;i<8;i++)assert.equal((await ir('certa',peloRepasse('198.51.100.5'))).status,200,'acertar não gasta o teto');
  let recusas=0;for(let i=0;i<60;i++)if((await ir('errada',peloRepasse('10.1.1.'+i))).status===401)recusas++;
  assert.equal(recusas,25,'5 + 25 = teto de 30 erros somados');
  assert.equal((await ir('certa',{'cf-connecting-ip':'192.0.2.77'})).status,200,'o caminho direto segue aberto');
});
