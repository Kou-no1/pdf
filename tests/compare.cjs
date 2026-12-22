"use strict";
const assert=require("node:assert/strict");
const {PDFDocument,degrees}=require("pdf-lib");
const {readFile}=require("node:fs/promises");

async function fixture(items) {
  const src=await PDFDocument.create();
  src.setTitle("ORIGINAL_ONLY");
  for (const [text,width=400,rotation=0] of items) {
    const sheet=src.addPage([width,500]);
    sheet.drawText(text,{x:55,y:260,size:40});
    sheet.setRotation(degrees(rotation));
  }
  return {buffer:Buffer.from(await src.save()),name:"原稿.pdf",mimeType:"application/pdf"};
}

module.exports=async function checkCompare(page) {
  const el=id=>page.locator("#"+id);
  const click=async id=>{
    await el(id).click();
    await page.locator("#controls:not([inert])").waitFor();
  };
  const pick=async(id,data)=>{
    await el(id).setInputFiles(data);
    await page.locator("#controls:not([inert])").waitFor();
  };
  const original=await fixture([["A"],["B"],["C",400,90]]);
  await pick("oldFile",original);
  await pick("newFile",original);
  await el("threshold").fill("0");
  await click("make");
  await el("review").waitFor();
  assert.match(await el("summary").innerText(),/変更あり 0組/);
  assert.ok(await el("export").isHidden());
  await el("threshold").fill("32");
  await pick("newFile",await fixture([["A"],["X"],["Y"],["C",420,90]]));
  await click("make");
  await click("nextPage");
  await page.locator("#review summary").click();
  await click("oldGap");
  assert.match(await el("details").innerText(),/追加/);
  assert.match(await el("summary").innerText(),/変更あり 3組/);
  await click("prev");
  assert.match(await el("details").innerText(),/画素差なし/);
  await click("nextChange");
  assert.match(await el("details").innerText(),/追加/);
  await click("nextChange");
  assert.match(await el("details").innerText(),/変更 [1-9]/);
  await click("toggle");
  assert.equal(await el("toggle").getAttribute("aria-pressed"),"false");
  await click("flip");
  assert.ok(await el("newPane").isHidden());
  await click("flip");
  assert.ok(await el("oldPane").isHidden());
  await click("both");
  await click("nextChange");
  assert.match(await el("details").innerText(),/用紙サイズ違い/);
  await el("zoom").check();
  for (const width of [320,375,768,1280]) {
    await page.setViewportSize({width,height:880});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.locator("#oldPane .viewport").evaluate(el=>{el.scrollLeft=80;});
  await page.waitForFunction(()=>document.querySelector("#newPane .viewport").scrollLeft===80);
  assert.ok(await el("save").isDisabled());
  await el("consent").check();
  await click("save");
  const [file]=await Promise.all([page.waitForEvent("download"),el("download").click()]);
  assert.equal(file.suggestedFilename(),"新旧比較.pdf");
  const result=await PDFDocument.load(await readFile(await file.path()));
  assert.equal(result.getPageCount(),3);
  assert.equal(result.getTitle(),undefined);
  await click("undo");
  assert.equal(await page.locator("#download[href]").count(),0);
  assert.ok(!await el("consent").isChecked());
  assert.ok(await el("undo").isDisabled());
  await el("threshold").fill("256");
  await click("make");
  assert.ok(await el("review").isHidden());
  assert.match(await el("status").innerText(),/0〜255/);
  await click("clear");
  assert.ok(await el("make").isDisabled());
};
