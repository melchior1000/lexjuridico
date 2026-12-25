const test=require('node:test');
test('diag',async()=>{
  const {PDFDocument,StandardFonts}=require('pdf-lib'),parse=require('pdf-parse');
  const solo=b=>Buffer.from(Uint8Array.from(b).buffer);const out=[];
  const t=async(n,b)=>{try{const r=await parse(b);out.push(n+' OK '+r.numpages+' '+r.text.trim().slice(0,30))}catch(e){out.push(n+' ERRO '+(e.message||e)+' '+String(e.stack||'').split('\n').slice(1,3).join('|'))}};
  const faz=async n=>{const pdf=await PDFDocument.create(),f=await pdf.embedFont(StandardFonts.Helvetica);for(let k=0;k<n;k++){const pg=pdf.addPage();for(let i=0;i<8;i++)pg.drawText('Linha '+i+' da replica',{x:40,y:760-i*18,size:11,font:f})}return pdf};
  for(const n of [1,40]){const p=await faz(n);
    const comum=await p.save({useObjectStreams:false}),comp=await (await faz(n)).save();
    await t('comum'+n+' '+comum.length,solo(comum));await t('comum-de-novo'+n,solo(comum));await t('compacto'+n+' '+comp.length,solo(comp));await t('compacto-u8'+n,new Uint8Array(comp));
    const re=await (await PDFDocument.load(comp)).save({useObjectStreams:false});await t('regravado'+n+' '+re.length,solo(re));await t('buffer.from'+n,Buffer.from(comum));}
  throw new Error('\n'+out.join('\n'));
});
