"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const core=require("../merge-core.js");
async function runCoreTests(core,check){
  function fakeFile(name,content,pages,err){
    const data=Uint8Array.from([...content].map(c=>c.charCodeAt(0)));
    return {name,size:data.length,pages,err,slice:(a,b)=>({arrayBuffer:async()=>data.slice(a,b).buffer}),arrayBuffer:async()=>data.buffer};
  }
  const a=fakeFile("a.pdf","%PDF-a",2),b=fakeFile("b.pdf","%PDF-b",1),bad=fakeFile("bad.pdf","not pdf",1),empty=fakeFile("empty.pdf","",0),encrypted=fakeFile("locked.pdf","%PDF-e",1),zero=fakeFile("zero.pdf","%PDF-z",0);
  const pdfs={"%PDF-a":["a1","a2"],"%PDF-b":["b1"],"%PDF-z":[]};
  const library={load:async bytes=>{const key=String.fromCharCode(...new Uint8Array(bytes));if(key==="%PDF-e")throw new Error("Encrypted PDF");const pages=pdfs[key];if(!pages)throw new Error("invalid");return {getPageCount:()=>pages.length,getPageIndices:()=>pages.map((_,i)=>i),pages};},create:async()=>{const pages=[];return {getPageCount:()=>pages.length,copyPages:async(src,indices)=>indices.map(i=>src.pages[i]),addPage:p=>pages.push(p),save:async()=>pages.slice()};}};
  const ea={id:"a",file:a,state:"ready",pages:2},eb={id:"b",file:b,state:"ready",pages:1};
  check("default filename",core.cleanOutputName("")==="merged.pdf");
  check("filename normalization",core.cleanOutputName("  報告/書.PDF  ")==="報告_書.pdf");
  check("reserved filename",core.cleanOutputName("CON.pdf")==="_CON.pdf");
  check("long filename",core.cleanOutputName("あ".repeat(200)).length===77);
  check("byte formatting",core.formatBytes(1024)==="1.0 KB");
  check("needs two PDFs",!core.canMerge([ea]));
  check("pending blocked",!core.canMerge([ea,{...eb,state:"pending"}]));
  check("error blocked",!core.canMerge([ea,{...eb,state:"error"}]));
  check("zero pages blocked",!core.canMerge([ea,{...eb,pages:0}]));
  check("valid ready",core.canMerge([ea,eb]));
  check("move down",core.moveTo([ea,eb],"a",1).map(e=>e.id).join("")==="ba");
  check("move up",core.moveTo([ea,eb],"b",0).map(e=>e.id).join("")==="ba");
  check("bounds safe",core.moveTo([ea,eb],"a",-1)[0]===ea);
  check("summarize",core.summarize([ea,eb,{id:"x",file:bad,state:"error"}]).pages===3&&core.summarize([ea,eb,{id:"x",file:bad,state:"error"}]).errors===1);
  check("inspect valid",await core.inspectFile(a,library)===2);
  async function rejects(fn,match){try{await fn();return false;}catch(e){return match(e);}}
  check("invalid header",await rejects(()=>core.inspectFile(bad,library),e=>e.code==="NOT_PDF"));
  check("empty file",await rejects(()=>core.inspectFile(empty,library),e=>e.code==="EMPTY"));
  check("encrypted file",await rejects(()=>core.inspectFile(encrypted,library),e=>core.errorMessage(e).includes("暗号化")));
  check("zero page file",await rejects(()=>core.inspectFile(zero,library),e=>e.code==="NO_PAGES"));
  const events=[];
  const merged=await core.mergeFiles([eb,ea],library,e=>events.push(e.stage));
  check("merge order",merged.pages===3&&merged.bytes.join(",")==="b1,a1,a2");
  check("progress stages",events.join(",")==="copy,copy,save");
  check("same source allowed", (await core.mergeFiles([ea,{...ea,id:"duplicate"}],library)).pages===4);
  check("reject not-ready merge",await rejects(()=>core.mergeFiles([ea],library),e=>e.code==="NOT_READY"));
  check("source failure identifies entry",await rejects(()=>core.mergeFiles([ea,{...eb,file:bad}],library),e=>e.entryId==="b"));
  check("page count mismatch",await rejects(()=>core.mergeFiles([ea,{...eb,pages:9}],library),e=>e.entryId==="b"&&e.cause.code==="CHANGED"));
}
test("25 core behavior assertions with mocked PDF engine",async()=>{await runCoreTests(core,(name,ok)=>assert.ok(ok,name));});
