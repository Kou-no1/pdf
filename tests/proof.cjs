"use strict";
const assert=require("node:assert/strict");
const {PDFDocument,PDFName,PDFRawStream,decodePDFRawStream,degrees}=require("pdf-lib");
const {readFile}=require("node:fs/promises");

module.exports=async function checkProof(page) {
  const src=await PDFDocument.create();
  src.setTitle("PROOF_SECRET");
  await src.attach(new Uint8Array([1,2,3]),"PROOF_SECRET.txt");
  for (const rotation of [0,90,180,270,0]) {
    const sheet=src.addPage([240,160]);
    sheet.setCropBox(10,10,220,140);
    sheet.setRotation(degrees(rotation));
    sheet.drawText("PROOF_SECRET",{x:80,y:80,size:7,opacity:0});
    const link=src.context.obj({Type:"Annot",Subtype:"Link",Rect:[20,20,22,22],
      A:{Type:"Action",S:"URI",URI:require("pdf-lib").PDFString.of("https://example.invalid/PROOF_SECRET")}});
    sheet.node.set(PDFName.of("Annots"),src.context.obj([src.context.register(link)]));
  }
  const click=id=>page.locator("#"+id).click();
  const text=id=>page.locator("#"+id).textContent();
  const noDownload=async()=>{
    assert.equal(await page.locator("#download").getAttribute("href"),null);
    assert.equal(await page.locator("#next").isVisible(),false);
  };
  await page.locator("#file").setInputFiles({name:"PROOF_SECRET.pdf",mimeType:"application/pdf",buffer:Buffer.from(await src.save())});
  await page.locator('[value="black"]').check();
  await page.locator("#blackTool summary").click();
  for(const id of ["leftEdge","topEdge","rightEdge","bottomEdge"]) {
    await page.locator("#"+id).fill(/left|top/.test(id)?"25":"75");
  }
  await click("addMask");
  await click("previewCopies");
  await page.locator("#applyCopies:enabled").waitFor();
  assert.match(await text("copyInfo"),/対象 1.*除外 2、3、4/);
  assert.equal(await page.locator("#copyImages canvas").count(),1);
  await click("applyCopies");
  assert.match(await text("count"),/黒塗り2件/);
  await page.locator("#batches button").click();
  assert.match(await text("count"),/黒塗り1件/);
  for (let i=0;i<3;i++) {
    await click("nextPage");
    await click("addMask");
  }
  // A16. The first page rendered but the second one could not be displayed.
  // Discard the entire proof in that case, including all prior confirmations.
  await click("make");
  await page.locator("#confirmProof:enabled").waitFor();
  await page.locator("#proofCanvas").evaluate(el=>{
    el.getContext=()=>{delete el.getContext;throw Error("synthetic drawing failure");};
  });
  await click("confirmProof");
  await page.locator("#proof").waitFor({state:"hidden"});
  await noDownload();
  await click("make");
  await click("confirmProof");
  await page.locator("#confirmProof:enabled").waitFor();
  await click("proofZoom");
  await click("proofPrev");
  await page.locator("#proofNext:enabled").waitFor();
  assert.match(await text("proofState"),/確認済み/);
  assert.ok(await page.locator("#confirmProof").isDisabled());
  await noDownload();
  await click("editProof");
  await click("undo");
  await click("redo");
  await click("make");
  await page.locator("#confirmProof:enabled").waitFor();
  assert.match(await text("proofState"),/全体で0ページ/);
  for(let i=0;i<5;i++) {
    await noDownload();
    await click("confirmProof");
  }
  await page.locator("#download").waitFor();
  const href=await page.locator("#download").getAttribute("href");
  await click("nextPage");
  await page.locator("#prev:enabled").waitFor();
  await click("zoom");
  assert.equal(await page.locator("#download").getAttribute("href"),href);
  const [file]=await Promise.all([page.waitForEvent("download"),click("download")]);
  assert.equal(file.suggestedFilename(),"黒塗り済み.pdf");
  const out=await PDFDocument.load(await readFile(await file.path()));
  assert.equal(out.getPageCount(),5);
  assert.equal(out.getTitle(),undefined);
  assert.ok(!out.catalog.get(PDFName.of("Names")));
  for (const [i,sheet] of out.getPages().entries()) {
    assert.equal(sheet.node.Annots()?.size()??0,0);
    const refs=sheet.node.Resources().lookup(PDFName.of("XObject")).values();
    assert.equal(refs.length,1);
    const stream=out.context.lookup(refs[0]);
    const data=decodePDFRawStream(stream).decode();
    const w=stream.dict.get(PDFName.of("Width")).asNumber();
    const h=stream.dict.get(PDFName.of("Height")).asNumber();
    assert.equal(data.length,w*h*3);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
      const inside=x>=Math.floor(w*.25)&&x<Math.ceil(w*.75)&&y>=Math.floor(h*.25)&&y<Math.ceil(h*.75);
      const pos=(y*w+x)*3;
      if(i<4 && inside) {
        assert.equal(data[pos]|data[pos+1]|data[pos+2],0);
      }
    }
    assert.equal(data[0],255);
    if(i===4)assert.equal(data[(Math.floor(h/2)*w+Math.floor(w/2))*3],255);
  }
  for(const [,obj] of out.context.enumerateIndirectObjects()) {
    if(obj instanceof PDFRawStream && !obj.dict.get(PDFName.of("Subtype"))) {
      assert.doesNotMatch(Buffer.from(decodePDFRawStream(obj).decode()).toString("latin1"),/PROOF_SECRET|\bBT\b/);
    }
  }
  await click("undo");
  await noDownload();

  // A13–16. One reverse drag on a four-page document. Compare the exact bytes
  // offered to the PDF.js worker for review with the saved result.
  src.removePage(4);
  await page.locator("#file").setInputFiles({name:"PROOF_SECRET.pdf",mimeType:"application/pdf",buffer:Buffer.from(await src.save())});
  await page.locator("#work:not([inert])").waitFor();
  await page.setViewportSize({width:1100,height:1100});
  await page.locator("#zoom").uncheck();
  const draw=async(pen,from,to)=>{
    await page.locator('[name=pen][value="'+pen+'"]').check();
    const sheet=page.locator("#canvas");
    await sheet.evaluate(el=>el.scrollIntoView({block:"center"}));
    const b=await sheet.boundingBox();
    await page.mouse.move(b.x+b.width*from,b.y+b.height*from);
    await page.mouse.down();
    await page.mouse.move(b.x+b.width*to,b.y+b.height*to);
    await page.mouse.up();
  };
  await draw("black",.8,-.01);
  assert.match(await text("count"),/黒塗り1件/);
  await draw("highlight",.15,.65);
  await page.evaluate(()=>{
    const original=Worker.prototype.postMessage;
    Worker.prototype.postMessage=function(m,...args){
      if(m?.action==="GetDocRequest" && m.data.data) {
        window.reviewBytes=Array.from(m.data.data);
        Worker.prototype.postMessage=original;
      }
      return original.call(this,m,...args);
    };
  });
  await click("make");
  await page.locator("#work:not([inert])").waitFor({state:"attached"});
  assert.ok(await page.locator("#proof").isVisible(),await text("status"));
  for(let i=0;i<4;i++) {
    await noDownload();
    await click("confirmProof");
  }
  const [save]=await Promise.all([page.waitForEvent("download"),click("download")]);
  const bytes=await readFile(await save.path());
  const reviewed=await page.evaluate(()=>window.reviewBytes);
  assert.ok(reviewed && Buffer.from(reviewed).equals(bytes));
  const doc=await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(),4);
  assert.equal(doc.getTitle(),undefined);
  assert.ok(!doc.catalog.get(PDFName.of("Names")));
  for(const [i,pg] of doc.getPages().entries()){
    assert.equal(pg.node.Annots()?.size()??0,0);
    const imgs=pg.node.Resources().lookup(PDFName.of("XObject")).values();
    assert.equal(imgs.length,1);
    const stream=doc.context.lookup(imgs[0]);
    const data=decodePDFRawStream(stream).decode();
    const w=stream.dict.get(PDFName.of("Width")).asNumber(),h=stream.dict.get(PDFName.of("Height")).asNumber();
    if(i===0) {
      for(let y=0;y<h*.78;y++)assert.ok(data.subarray(y*w*3,(y*w+Math.floor(w*.78))*3).every(n=>n===0));
      assert.equal(data.at(-1),255);
    } else assert.equal(data[0],255);
  }
  for(const [,obj] of doc.context.enumerateIndirectObjects()) {
    if(obj instanceof PDFRawStream && !obj.dict.get(PDFName.of("Subtype"))) {
      assert.doesNotMatch(Buffer.from(decodePDFRawStream(obj).decode()).toString("latin1"),/PROOF_SECRET|\bBT\b/);
    }
  }
};
