"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {PDFDocument,degrees}=require("pdf-lib");
const core=require("../merge-core.js");
async function fixture(name,sizes){
  const doc=await PDFDocument.create();
  for(const [w,h,rotation] of sizes){const page=doc.addPage([w,h]);if(rotation)page.setRotation(degrees(rotation));}
  const bytes=await doc.save();
  return new File([bytes],name,{type:"application/pdf"});
}
test("real PDFs: preserve order, page count, mixed size and rotation",async()=>{
  const a=await fixture("A.pdf",[[595,842,0],[842,595,90]]);
  const b=await fixture("B.pdf",[[420,297,180]]);
  const entries=[];
  for(const [id,file] of [["b",b],["a",a]])entries.push({id,file,state:"ready",pages:await core.inspectFile(file,PDFDocument)});
  const result=await core.mergeFiles(entries,PDFDocument);
  const doc=await PDFDocument.load(result.bytes);
  assert.equal(result.pages,3);
  assert.deepEqual(doc.getPages().map(p=>[p.getWidth(),p.getHeight(),p.getRotation().angle]),[[420,297,180],[595,842,0],[842,595,90]]);
});
test("real PDF: same source twice and file with empty MIME",async()=>{
  const a=await fixture("original.pdf",[[200,300,0]]);
  const file=new File([await a.arrayBuffer()],"コピー.pdf",{type:""});
  const pages=await core.inspectFile(file,PDFDocument);
  const r=await core.mergeFiles([{id:"a",file,state:"ready",pages},{id:"b",file,state:"ready",pages}],PDFDocument);
  assert.equal((await PDFDocument.load(r.bytes)).getPageCount(),2);
});
test("real parser rejects malformed PDF",async()=>{
  const broken=new File(["%PDF-1.7\ninvalid PDF"],"broken.pdf",{type:"application/pdf"});
  await assert.rejects(()=>core.inspectFile(broken,PDFDocument));
});

// Generated with pypdf; synthetic one-page encrypted fixture (no user data).
test("real encrypted PDF is rejected without weakening protection",async()=>{
  const locked=new File([Buffer.from("JVBERi0xLjMKJeLjz9MKMSAwIG9iago8PAovUHJvZHVjZXIgPGVmOTkwMjI0ZWI+Cj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9UeXBlIC9QYWdlcwovQ291bnQgMQovS2lkcyBbIDQgMCBSIF0KPj4KZW5kb2JqCjMgMCBvYmoKPDwKL1R5cGUgL0NhdGFsb2cKL1BhZ2VzIDIgMCBSCj4+CmVuZG9iago0IDAgb2JqCjw8Ci9UeXBlIC9QYWdlCi9SZXNvdXJjZXMgPDwKPj4KL01lZGlhQm94IFsgMC4wIDAuMCAyMDAgMzAwIF0KL1BhcmVudCAyIDAgUgo+PgplbmRvYmoKNSAwIG9iago8PAovViAyCi9SIDMKL0xlbmd0aCAxMjgKL1AgNDI5NDk2NzI5MgovRmlsdGVyIC9TdGFuZGFyZAovTyA8OTViYWMxYjgzYWQ5OWI4MzQyYTYyMGFkMGE5MDA5Mzg4MThiODllNDBiZDBkYzgwOTlkMGNiYWM5MTBlMmE1MT4KL1UgPGY1ZjY5Zjc4OTA5MzE1ZjE1MzVkNzI4NWNiYmY2YzAzMjhiZjRlNWU0ZTc1OGE0MTY0MDA0ZTU2ZmZmYTAxMDg+Cj4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMTUgMDAwMDAgbiAKMDAwMDAwMDA1OSAwMDAwMCBuIAowMDAwMDAwMTE4IDAwMDAwIG4gCjAwMDAwMDAxNjcgMDAwMDAgbiAKMDAwMDAwMDI2MSAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9TaXplIDYKL1Jvb3QgMyAwIFIKL0luZm8gMSAwIFIKL0lEIFsgPDYyMzE2MzY1NjYzMDMzNjYzNDY1MzczNTM3Mzc2MjY2MzMzOTM2MzE2NDY1NjQ2MTM5MzYzNDM0Mzk2NTYxMzA+IDw2MjMxNjM2NTY2MzAzMzY2MzQ2NTM3MzUzNzM3NjI2NjMzMzkzNjMxNjQ2NTY0NjEzOTM2MzQzNDM5NjU2MTMwPiBdCi9FbmNyeXB0IDUgMCBSCj4+CnN0YXJ0eHJlZgo0NzYKJSVFT0YK","base64")],"locked.pdf",{type:"application/pdf"});
  await assert.rejects(()=>core.inspectFile(locked,PDFDocument),error=>core.errorMessage(error).includes("暗号化"));
});
