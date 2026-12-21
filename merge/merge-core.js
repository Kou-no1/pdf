"use strict";
// PDF processing logic, shared by the browser and Node tests.
const core = (function buildCore(){
  function formatBytes(bytes){
    if(bytes<1024)return bytes+" B";
    if(bytes<1024*1024)return (bytes/1024).toFixed(1)+" KB";
    return (bytes/(1024*1024)).toFixed(1)+" MB";
  }
  function cleanOutputName(value){
    let s=String(value||"").trim().replace(/\.pdf$/i,"").replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,"_").replace(/[. ]+$/g,"");
    if(!s||s==="."||s==="..")s="merged";
    if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))s="_"+s;
    let out="",bytes=0;
    for(const ch of s){const n=ch.codePointAt(0),len=n<128?1:n<2048?2:n<65536?3:4;if(bytes+len>220)break;out+=ch;bytes+=len;}
    return (out.replace(/[. ]+$/g,"")||"merged")+".pdf";
  }
  function canMerge(entries){return entries.length>=2&&entries.every(e=>e.state==="ready"&&Number.isInteger(e.pages)&&e.pages>0);}
  function moveTo(entries,id,targetIndex){
    const from=entries.findIndex(e=>e.id===id);
    if(from<0||!Number.isInteger(targetIndex)||targetIndex<0||targetIndex>=entries.length||from===targetIndex)return entries.slice();
    const result=entries.slice();result.splice(targetIndex,0,result.splice(from,1)[0]);return result;
  }
  function summarize(entries){return entries.reduce((a,e)=>{a.files++;a.bytes+=e.file.size;if(e.state==="ready"){a.pages+=e.pages;a.ready++;}else if(e.state==="error")a.errors++;else a.pending++;return a;},{files:0,bytes:0,pages:0,ready:0,errors:0,pending:0});}
  function fail(code){const e=new Error(code);e.code=code;return e;}
  function errorMessage(error){
    if(error&&error.code==="NOT_PDF")return "PDF形式として読み取れません。元のファイルを確認してください。";
    if(error&&error.code==="EMPTY")return "ファイルが空です。";
    if(error&&error.code==="NO_PAGES")return "ページのないPDFは結合できません。";
    if(error&&error.code==="CHANGED")return "読み込み時とページ数が一致しません。ファイルを追加し直してください。";
    if(/encrypt|password/i.test(String(error&&error.name)+" "+String(error&&error.message)))return "パスワード保護・暗号化されたPDFには対応していません。";
    if(error instanceof RangeError||/memory|allocation|array buffer/i.test(String(error&&error.message)))return "端末のメモリが不足している可能性があります。ファイル数や容量を減らしてください。";
    return "PDFを処理できませんでした。破損・非対応形式などを確認してください。";
  }
  async function readPDF(file,PDFDocument){
    if(!file.size)throw fail("EMPTY");
    const header=String.fromCharCode(...new Uint8Array(await file.slice(0,1024).arrayBuffer()));
    if(!header.includes("%PDF-"))throw fail("NOT_PDF");
    const pdf=await PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false});
    const count=pdf.getPageCount();
    if(!Number.isInteger(count)||count<1)throw fail("NO_PAGES");
    return pdf;
  }
  async function inspectFile(file,PDFDocument){return (await readPDF(file,PDFDocument)).getPageCount();}
  async function mergeFiles(entries,PDFDocument,report=()=>{}){
    if(!canMerge(entries))throw fail("NOT_READY");
    const output=await PDFDocument.create();
    for(let i=0;i<entries.length;i++){
      const entry=entries[i];report({stage:"copy",index:i,total:entries.length,entry});
      try{
        const src=await readPDF(entry.file,PDFDocument);
        if(src.getPageCount()!==entry.pages)throw fail("CHANGED");
        const pages=await output.copyPages(src,src.getPageIndices());
        if(pages.length!==entry.pages)throw fail("CHANGED");
        for(const page of pages)output.addPage(page);
      }catch(error){
        const failure=new Error(errorMessage(error));failure.entryId=entry.id;failure.cause=error;throw failure;
      }
    }
    const expected=summarize(entries).pages;
    if(output.getPageCount()!==expected)throw fail("CHANGED");
    report({stage:"save",index:entries.length,total:entries.length});
    const bytes=await output.save();
    if(!bytes||!bytes.length)throw fail("EMPTY");
    return {bytes,pages:expected};
  }
  return {formatBytes,cleanOutputName,canMerge,moveTo,summarize,errorMessage,inspectFile,mergeFiles};
})();
if (typeof module !== "undefined" && module.exports) module.exports = core;
else globalThis.PDFMergeCore = Object.freeze(core);
