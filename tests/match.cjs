"use strict";
const assert=require("node:assert/strict");
const {PDFDocument}=require("pdf-lib");
const {readFile}=require("node:fs/promises");
const JSZip=require("jszip");

// B07–08. The visible ID is correct but the text layer is one record off.
// Observe the dimensions of the *real* OCR inputs, without replacing recognition.
module.exports=async function checkMatch(page) {
  const src=await PDFDocument.create();
  for (const [visible,invisible] of [["11","22"],["22","11"],["33",null]]) {
    const png=await page.evaluate(id=>{
      const c=document.createElement("canvas");
      c.width=800;
      c.height=800;
      const ctx=c.getContext("2d");
      ctx.fillStyle="white";
      ctx.fillRect(0,0,800,800);
      ctx.fillStyle="black";
      ctx.font='bold 70px "Noto Sans CJK JP", sans-serif';
      ctx.fillText(id,115,180);
      ctx.fillText("見本",430,180);
      ctx.fillText("対象外",250,630);
      return c.toDataURL();
    },visible);
    // Different paper on #33 prevents reusing the field position. The
    // operator can still compare the actual printed ID and name manually.
    const sheet=src.addPage(invisible?[400,400]:[300,420]);
    sheet.drawImage(await src.embedPng(png),sheet.getSize());
    if (invisible) sheet.drawText(invisible,{x:60,y:310,size:30,opacity:0});
  }
  const el=id=>page.locator("#"+id);
  await el("file").setInputFiles({name:"sample.pdf",mimeType:"application/pdf",buffer:Buffer.from(await src.save())});
  await el("paste").fill("番号,氏名\n11,見本\n22,見本\n33,見本");
  await el("read").click();
  await el("assign").click();
  await el("matchStart").click();
  await el("matchSheet").waitFor();
  assert.ok(await el("make").isDisabled());
  await el("matchName").check();
  for (const [key,x,w] of [["fieldId","10","25"],["fieldName","50","30"]]) {
    await el(key).check();
    for (const [field,value] of Object.entries({x,y:"10",w,h:"20"})) await el("field-"+field).fill(value);
  }
  await page.evaluate(()=>{
    const send=Worker.prototype.postMessage, end=Worker.prototype.terminate;
    const workers=new Set(),sizes=[];
    let terminated=0;
    Worker.prototype.postMessage=function(data,...args) {
      if (data?.jpeg && data.mode==="layout") {
        workers.add(this);
        const blob=new Blob([data.jpeg],{type:"image/jpeg"});
        sizes.push(createImageBitmap(blob).then(img=>{
          const size=[img.width,img.height]; img.close(); return size;
        }));
      }
      return send.call(this,data,...args);
    };
    Worker.prototype.terminate=function(){
      if (workers.has(this)) terminated++;
      return end.call(this);
    };
    window.finishMatchTest=async ()=>{
      Worker.prototype.postMessage=send;
      Worker.prototype.terminate=end;
      return {workers:workers.size,terminated,sizes:await Promise.all(sizes)};
    };
  });
  await el("matchRun").click();
  await page.locator("#controls:not([inert]) #make:enabled").waitFor({timeout:60000});
  const stats=await page.evaluate(()=>window.finishMatchTest());
  assert.equal(stats.workers,1);
  assert.equal(stats.terminated,1);
  assert.equal(stats.sizes.length,4);
  for(const [i,[w,h]] of stats.sizes.entries()){
    assert.ok(Math.abs(w-(i%2?300:250))<=2 && Math.abs(h-200)<=2);
  }
  const list=await page.locator("#matchList p").allTextContents();
  assert.match(list[0],/11番.*不一致/);
  assert.match(list[1],/22番.*不一致/);
  assert.match(list[2],/用紙違い・未検査/);
  await el("make").click();
  await el("idCorrect").waitFor();
  assert.ok(await el("confirm").isDisabled());
  assert.equal(await page.locator("#download[href]").count(),0);
  await el("nameCorrect").fill("見本");
  await el("idCorrect").fill("22");
  assert.ok(await el("confirm").isDisabled());
  await el("idCorrect").fill("11");
  await el("confirm").click();
  await page.locator("#controls:not([inert]) #reviewName").filter({hasText:"22"}).waitFor();
  assert.ok(await el("confirm").isDisabled());
  assert.ok(await el("final").isHidden());
  await el("field-h").fill("21");
  assert.ok(await el("review").isHidden());
  assert.ok(await el("make").isDisabled());
  assert.equal(await page.locator("#download[href]").count(),0);

  // Re-run real OCR after changing the field. Everyone, including #11
  // who was already confirmed, must be reviewed before the ZIP is available.
  await el("matchRun").click();
  await page.locator("#controls:not([inert]) #make:enabled").waitFor({timeout:60000});
  await el("make").click();
  for (const id of ["11","22","33"]) {
    await page.locator("#controls:not([inert]) #reviewName").filter({hasText:id}).waitFor();
    assert.match(await el("verdict").innerText(),id==="33"?/用紙違い・未検査/:/不一致/);
    assert.equal(await el("idCorrect").inputValue(),"");
    assert.equal(await el("nameCorrect").inputValue(),"");
    assert.ok(await el("confirm").isDisabled());
    await el("idCorrect").fill(id);
    await el("nameCorrect").fill("別名");
    assert.ok(await el("confirm").isDisabled());
    assert.ok(await el("final").isHidden());
    assert.equal(await page.locator("#download[href]").count(),0);
    await el("nameCorrect").fill("見本");
    await el("confirm").click();
  }
  await el("zip").click();
  const [download]=await Promise.all([page.waitForEvent("download"),el("download").click()]);
  const zip=await JSZip.loadAsync(await readFile(await download.path()),{checkCRC32:true});
  assert.deepEqual(Object.keys(zip.files).sort(),["個票_11.pdf","個票_22.pdf","個票_33.pdf"]);
  for (const name of Object.keys(zip.files)) {
    const sheet=await PDFDocument.load(await zip.file(name).async("uint8array"));
    assert.equal(sheet.getPageCount(),1);
    assert.deepEqual(sheet.getPage(0).getSize(),name==="個票_33.pdf"?
      {width:300,height:420}:{width:400,height:400});
  }
  await el("field-h").fill("22");
  assert.ok(await el("final").isHidden());
  assert.equal(await page.locator("#download[href]").count(),0);
  console.log("B07 / B08 cropped OCR, same worker, conflict, manual correction, ZIP and invalidation passed");
};
