"use strict";
const assert = require("node:assert/strict");
const {PDFDocument} = require("pdf-lib");
const JSZip = require("jszip");
const {readFile} = require("node:fs/promises");

// A03. Delay the completion of real tasks, not the app's own cancellation logic.
// The gates are restored after each operation and are never part of the app.
module.exports = async function checkCancel(page) {
  const pdf=await PDFDocument.create();
  pdf.addPage([128,160]).drawRectangle({x:15,y:50,width:50,height:30});
  const sample={name:"sample.pdf",mimeType:"application/pdf",buffer:Buffer.from(await pdf.save())};
  const select=()=>page.locator("#file").setInputFiles(sample);
  const click=id=>page.locator(id).click();

  async function interrupt(phase,action,duplicate) {
    await page.evaluate(async phase=>{
      const {engine,zipEngine}=await import("../engines.mjs");
      let proto,key;
      if (phase==="read") {
        proto=File.prototype; key="arrayBuffer";
      } else if (phase==="render") {
        const mini=await window.PDFLib.PDFDocument.create();
        mini.addPage([128,160]);
        const task=(await engine()).getDocument({data:await mini.save(),isEvalSupported:false});
        try {
          proto=Object.getPrototypeOf(await (await task.promise).getPage(1));
        } finally { await task.destroy(); }
        key="render";
      } else if (phase==="save") {
        proto=window.PDFLib.PDFDocument.prototype; key="save";
      } else {
        proto=(await zipEngine()).prototype; key="generateAsync";
      }
      const method=proto[key];
      const own=Object.hasOwn(proto,key);
      let resume;
      const paused=new Promise(resolve=>{resume=resolve;});
      const gate=window.cancelTest={calls:0,waiting:false,release(){
        if (own) proto[key]=method;
        else delete proto[key];
        resume();
      }};
      async function hold(promise) {
        const value=await promise;
        gate.waiting=true;
        await paused;
        return value;
      }
      proto[key]=function(...args){
        gate.calls++;
        const task=method.apply(this,args);
        return phase==="render" ? {promise:hold(task.promise),cancel:()=>task.cancel()} : hold(task);
      };
    },phase);
    await action();
    await page.waitForFunction(()=>window.cancelTest.waiting,undefined,{timeout:15000});
    assert.ok(await page.locator("#controls").evaluate(el=>el.inert),phase);
    if (duplicate) await page.locator(duplicate).dispatchEvent("click");
    else await select();
    await click("#cancel");
    assert.equal(await page.locator("#download[href]").count(),0);
    assert.ok(await page.locator("#controls").evaluate(el=>el.inert),phase);
    assert.equal(await page.evaluate(()=>{window.cancelTest.release();return window.cancelTest.calls;}),1,phase);
    await page.locator("#controls:not([inert])").waitFor();
    assert.match(await page.locator("#status").innerText(),/中止しました/,phase);
    assert.equal(await page.locator("#download[href]").count(),0,phase);
    assert.ok(await page.locator("#review").isHidden(),phase);
    assert.ok(await page.locator("#final").isHidden(),phase);
  }
  await interrupt("read",select);
  await select();
  await page.locator("#paste").fill("番号,氏名\n01,見本");
  await click("#read");
  await click("#assign");
  for (const phase of ["render","save"]) await interrupt(phase,()=>click("#make"),"#make");
  async function confirm() {
    await click("#make");
    await click("#controls:not([inert]) #confirm:enabled");
    await page.locator("#zip").waitFor();
  }
  await confirm();
  await interrupt("zip",()=>click("#zip"),"#zip");

  // A28. Exercise the real archive path up to the final size check. Only
  // override the synthetic result's reported size, without allocating 100 MiB.
  await confirm();
  await page.evaluate(async()=>{
    const {zipEngine}=await import("../engines.mjs");
    const proto=(await zipEngine()).prototype;
    const generate=proto.generateAsync;
    proto.generateAsync=async function(...args) {
      proto.generateAsync=generate;
      const blob=await generate.apply(this,args);
      Object.defineProperty(blob,"size",{value:100*1024**2+1});
      return blob;
    };
  });
  await click("#zip");
  await page.locator("#status").filter({hasText:/100 MiB.*120 dpi/}).waitFor();
  assert.equal(await page.locator("#download[href]").count(),0);
  assert.ok(await page.locator("#final").isHidden());
  assert.ok(await page.locator("#review").isHidden());
  await page.locator('[name=dpi][value="120"]').check();
  await click("#assign");
  console.log("A28 individual: refused oversized ZIP and offered 120 dpi retry");
  await confirm();
  await click("#zip");
  const [download]=await Promise.all([page.waitForEvent("download"),click("#download[href]")]);
  const zip=await JSZip.loadAsync(await readFile(await download.path()),{checkCRC32:true});
  assert.deepEqual(Object.keys(zip.files),["個票_01.pdf"]);
  assert.equal((await PDFDocument.load(await zip.file("個票_01.pdf").async("uint8array"))).getPageCount(),1);
  console.log("A03 individual: cancel read/render/save/ZIP and retry passed");
};
