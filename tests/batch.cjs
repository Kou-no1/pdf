"use strict";
const assert=require("node:assert/strict");
const {PDFDocument,degrees}=require("pdf-lib");
const JSZip=require("jszip");
const {readFile}=require("node:fs/promises");

module.exports=async function checkBatch(page) {
  const el=id=>page.locator("#"+id);
  const fixture=(name,bytes)=>({name,mimeType:"application/pdf",buffer:Buffer.from(bytes)});
  const simple=await PDFDocument.create();
  simple.addPage([160,200]).setRotation(degrees(270));
  simple.setTitle("test only");
  const small=await simple.save();
  const large=await PDFDocument.create();
  const image=await large.embedJpg(await page.evaluate(()=>{
    const c=document.createElement("canvas");
    c.width=800;c.height=1100;
    const ctx=c.getContext("2d"), pixels=ctx.createImageData(c.width,c.height);
    let seed=315;
    for(let i=0;i<pixels.data.length;i++) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      pixels.data[i]=i%4===3 ? 255 : seed>>>24;
    }
    ctx.putImageData(pixels,0,0);
    return c.toDataURL("image/jpeg",.90);
  }));
  for(let i=0;i<2;i++) large.addPage([595,842]).drawImage(image,{width:595,height:842});
  const files=Array.from({length:8},()=>fixture("合成.pdf",small));
  files.push(fixture("写真.pdf",await large.save()),fixture("失敗.pdf","bad"));
  const process=async action=>{
    await el(action).click();
    await page.locator("#controls:not([inert]) #summary").waitFor({timeout:60000});
  };
  async function zip() {
    await el("zip").click();
    const [download]=await Promise.all([page.waitForEvent("download"),el("download").click()]);
    return JSZip.loadAsync(await readFile(await download.path()),{checkCRC32:true});
  }
  await el("file").setInputFiles(files);
  await el("work").waitFor();
  await el("target").fill("0.1");
  assert.equal(await page.locator("#queue .entry").first().innerText(),"保存名　001.pdf");
  await el("original").check();
  assert.equal(await page.locator("#queue .entry").nth(1).innerText(),"保存名　002_合成.pdf");
  await el("original").uncheck();
  await process("make");
  assert.equal(await page.locator(".outcome").filter({hasText:"成功"}).count(),8);
  assert.equal(await page.locator(".outcome").filter({hasText:"失敗"}).count(),1);
  assert.equal(await page.locator(".outcome").filter({hasText:"目標未達"}).count(),1);
  assert.match(await el("omitted").innerText(),/除外 2件.*009.pdf.*010.pdf/);
  assert.ok(await el("zip").isDisabled());
  await el("ack").check();
  const partial=await zip();
  assert.equal(Object.keys(partial.files).length,8);
  assert.equal(partial.file("009.pdf"),null);
  assert.equal(partial.file("010.pdf"),null);
  await page.locator("#queue input").check();
  assert.ok(await el("zip").isDisabled());
  assert.equal(await page.locator("#download[href]").count(),0);
  await el("ack").check();
  const approved=await zip();
  assert.equal(Object.keys(approved.files).length,9);
  assert.ok(approved.file("009.pdf"));
  await page.evaluate(()=>{
    const slice=File.prototype.slice;
    window.sliceCount=0;
    File.prototype.slice=function(...args) { window.sliceCount++;return slice.apply(this,args); };
    window.restoreSlice=()=>{ File.prototype.slice=slice;return window.sliceCount; };
  });
  await process("retry");
  assert.equal(await page.evaluate(()=>window.restoreSlice()),1);
  assert.ok(await el("zip").isDisabled());
  assert.equal(await page.locator("#download[href]").count(),0);
  await el("file").setInputFiles([fixture("A.pdf",small),fixture("B.pdf",small)]);
  await page.locator('[value="rename"]').check();
  await el("original").check();
  await page.locator("#queue button").nth(1).click();
  await process("make");
  const renamed=await zip();
  assert.deepEqual(await renamed.file("001_B.pdf").async("nodebuffer"),Buffer.from(small));
  await page.locator('[value="rotate"]').check();
  assert.equal(await page.locator("#download[href]").count(),0);
  await process("make");
  const rotated=await zip();
  const out=await PDFDocument.load(await rotated.file("002_A.pdf").async("uint8array"));
  assert.equal(out.getPage(0).getRotation().angle,0);
  await el("file").setInputFiles([{name:"test.zip",mimeType:"application/zip",buffer:Buffer.from("PK")}]);
  assert.ok(await el("work").isHidden());
  assert.equal(await page.locator("#download[href]").count(),0);
  console.log("C04 10 files, failed-only retry, approval, partial ZIP, rotation and naming passed");
};
