"use strict";
const assert=require("node:assert/strict");
const {PDFDocument,PDFName,PDFRawStream,decodePDFRawStream}=require("pdf-lib");
const {readFile}=require("node:fs/promises");

module.exports=async function checkGuide(page) {
  const home=new URL("../",page.url()).href;
  const src=await PDFDocument.create();
  src.setTitle("PROOF_SECRET");
  src.addPage([220,140]).drawText("PROOF_SECRET",{x:60,y:60,size:9});
  const file={name:"PROOF_SECRET.pdf",mimeType:"application/pdf",buffer:Buffer.from(await src.save())};
  const el=id=>page.locator("#"+id);
  async function transfer(tool) {
    // Record only synthetic data, in this test's memory. Observe the actual
    // file passed to the one-use BroadcastChannel, including its bytes.
    await page.evaluate(()=>{
      const original=BroadcastChannel.prototype.postMessage;
      window.transferred=new Promise(resolve=>{
        BroadcastChannel.prototype.postMessage=function(msg){
          if(msg?.files){
            BroadcastChannel.prototype.postMessage=original;
            resolve(msg.files);
          }
          return original.call(this,msg);
        };
      });
    });
    const [download]=await Promise.all([page.waitForEvent("download"),el("download").click()]);
    const saved=await readFile(await download.path());
    const [next]=await Promise.all([page.context().waitForEvent("page"),
      page.locator('#next button[data-target="'+tool+'"]').click()]);
    await next.locator("#work").waitFor();
    assert.equal(next.url(),home+tool+"/");
    const sent=await page.evaluate(async()=>{
      const files=await window.transferred;
      return {count:files.length,type:files[0].type,data:Array.from(new Uint8Array(await files[0].arrayBuffer()))};
    });
    assert.equal(sent.count,1);
    assert.equal(sent.type,"application/pdf");
    assert.ok(saved.equals(Buffer.from(sent.data)));
    assert.ok(!saved.equals(file.buffer));
    const pdf=await PDFDocument.load(saved);
    assert.equal(pdf.getTitle(),undefined);
    assert.equal(pdf.getPageCount(),1);
    for(const [,obj] of pdf.context.enumerateIndirectObjects()){
      if(!(obj instanceof PDFRawStream)||obj.dict.get(PDFName.of("Subtype"))) continue;
      assert.doesNotMatch(Buffer.from(decodePDFRawStream(obj).decode()).toString("latin1"),/PROOF_SECRET|\bBT\b/);
    }
    return next;
  }

  await page.goto(home+"scan/");
  await el("file").setInputFiles(file);
  await el("make").click();
  const word=await transfer("docx");
  assert.match(await word.locator("#status").innerText(),/補正.pdf/);
  await word.locator("#ocr").check();
  await word.close();

  await page.goto(home+"mark/");
  await el("file").setInputFiles(file);
  await page.locator('[name=pen][value="black"]').check();
  await page.locator("#blackTool summary").click();
  for (const side of ["leftEdge","topEdge","rightEdge","bottomEdge"])
    await el(side).fill(/left|top/.test(side)?"10":"90");
  await el("addMask").click();
  await el("make").click();
  await page.locator("#confirmProof:enabled").waitFor();
  assert.equal(await page.locator("#next button:visible").count(),0);
  await el("confirmProof").click();
  const print=await transfer("print");
  assert.match(await print.locator("#status").innerText(),/黒塗り済み.pdf/);
  await print.close();
  await page.goto(home+"individual/");
  assert.equal(await page.locator("[data-target]").count(),0);

  // Even a failed replacement must retire the previous result.
  await page.goto(home+"pages/");
  await el("file").setInputFiles(file);
  await el("make").click();
  await el("download").waitFor();
  assert.ok(await page.locator("#next button:visible").count());
  page.once("dialog",dialog=>dialog.accept());
  await el("file").setInputFiles({...file,name:"broken.pdf",buffer:Buffer.from("broken")});
  await page.locator("#status").filter({hasText:"PDFを開けません"}).waitFor();
  assert.equal(await el("download").getAttribute("href"),null);
  assert.equal(await page.locator("#next button:visible").count(),0);
  assert.equal(await page.locator("#grid li").count(),1);

  await page.goto(home);
  assert.equal(await page.locator(".purpose h2").count(),4);
  assert.equal(await page.locator(".tool").count(),14);
  assert.equal(new Set(await page.locator(".tool").evaluateAll(ns=>ns.map(n=>n.href))).size,14);
  assert.equal(await page.locator(".paths a").count(),3);
  console.log("C08 confirmed byte-for-byte scan → DOCX, redaction → print, no individual sender");
};
