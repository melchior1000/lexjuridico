// Limite de senhas erradas de cada aparelho, no ar, com dados inventados: a sexta tentativa deste aparelho é recusada nos dois caminhos.
for(const [nome,u] of [['reserva','https://lexjuridico.vercel.app/servidor/api/login'],['direto','https://lex-juridico.onrender.com/api/login']]){
  const s=[];for(let i=0;i<6;i++){const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'teste@exemplo.invalid',senha:'inventada-'+i})});s.push(r.status)}
  console.log(s.slice(0,5).every(x=>x===401)&&s[5]===429?'PASSOU':'FALHOU',nome,s.join(' '));
}
