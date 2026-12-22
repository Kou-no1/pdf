"use strict";
const assert=require("node:assert/strict");
const {PDFDocument}=require("pdf-lib");

// Landscape sheets keep the button at the same position after it advances.
// A double-click must confirm only the person or page that was on screen.
module.exports=async function checkDoubleClick(page,home) {
  const src=await PDFDocument.create();
  for (let i=1;i<=4;i++) src.addPage([842,595]).drawText(String(i),{x:80,y:480,size:60});
  const file={name:"sample.pdf",mimeType:"application/pdf",buffer:Buffer.from(await src.save())};
  const el=id=>page.locator("#"+id);
  const size=page.viewportSize();
  await page.setViewportSize({width:1280,height:1000});
  async function twice(id,gap) {
    await page.locator("#"+id+":enabled").waitFor();
    await el(id).scrollIntoViewIfNeeded();
    const b=await el(id).boundingBox(), x=b.x+b.width/2, y=b.y+b.height/2;
    await page.mouse.click(x,y);
    await page.waitForTimeout(gap);
    await page.mouse.click(x,y);
    await page.locator("#"+id+":enabled").waitFor();
  }
  await page.goto(home+"individual/");
  await el("file").setInputFiles(file);
  await el("paste").fill("番号\n01\n02\n03\n04");
  await el("read").click();
  await el("assign").click();
  await el("make").click();
  await twice("confirm",250);
  assert.match(await el("progress").textContent(),/4人中1人確認/);
  assert.match(await el("reviewName").textContent(),/^02/);
  await twice("confirm",400);
  assert.match(await el("progress").textContent(),/4人中2人確認/);

  await page.goto(home+"mark/");
  await el("file").setInputFiles(file);
  await page.locator('[name=pen][value="black"]').check();
  await page.locator("#blackTool summary").click();
  await el("addMask").click();
  await el("make").click();
  await twice("confirmProof",250);
  assert.match(await el("proofState").textContent(),/^2 \/ 4 .*全体で1ページ/);
  await twice("confirmProof",400);
  assert.match(await el("proofState").textContent(),/^3 \/ 4 .*全体で2ページ/);
  await page.setViewportSize(size);
  console.log("Double-click confirms one person or page only");
};
