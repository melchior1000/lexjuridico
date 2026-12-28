'use strict';
// Tribunal pelo número do processo (Res. CNJ 65/2008: segmento, tribunal e origem), sem depender de nada.
// Os processos federais de Minas nasceram no TRF1 (4.01.38xx) e hoje correm no TRF6 (Lei 14.226/2021).
const UF=['','AC','AL','AP','AM','BA','CE','DFT','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SE','SP','TO'];
function tribunalDoCnj(v){
  const d=String(v||'').replace(/\D/g,'');if(d.length!==20)return null;
  const j=d[13],tr=Number(d.slice(14,16));
  if(j==='8')return UF[tr]?'TJ'+UF[tr]:null;
  if(j==='4')return tr===1&&d.slice(16,18)==='38'?'TRF6':tr>=1&&tr<=6?'TRF'+tr:null;
  if(j==='5')return tr>=1&&tr<=24?'TRT'+tr:null;
  return j==='3'?'STJ':null;
}
module.exports={tribunalDoCnj};
