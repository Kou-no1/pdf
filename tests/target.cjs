"use strict";
const assert=require("node:assert/strict");
const {PDFDocument,degrees,decodePDFRawStream}=require("pdf-lib");

module.exports=async function checkTarget(page) {
  async function saved() {
    const [download]=await Promise.all([page.waitForEvent("download"),page.locator("#download").click()]);
    return require("node:fs/promises").readFile(await download.path());
  }
  const pick=async buffer=>{
    await page.locator("#file").setInputFiles({name:"sample.pdf",mimeType:"application/pdf",buffer:Buffer.from(buffer)});
    await page.locator("#work").waitFor();
  };
  const make=async ()=>{
    await page.locator("#make").click();
    await page.locator("#proof").waitFor();
    const trials=await page.locator("#attempts p").allTextContents();
    console.log("P10",trials.join(", "));
    return trials;
  };
  const original=await PDFDocument.create();
  for(let i=1;i<=5;i++){
    const sheet=original.addPage([300,420]);
    sheet.setRotation(degrees(90*(i%4)));
    sheet.setCropBox(10,20,280,370);
    sheet.drawText("Sheet "+i,{x:50,y:85});
  }
  await pick(await original.save());
  await page.locator('[value="target"]').check();
  assert.match(await page.locator("#plan").innerText(),/元のPDFで収まります/);
  assert.match((await make())[0],/^元のPDF/);
  await page.locator("#rebuild").check();
  assert.ok(await page.locator("#result").isHidden());
  assert.match((await make())[0],/^150 dpi/);
  assert.match(await page.locator("#summary").innerText(),/元より大きく/);
  await page.locator('[value="four"]').check();
  await page.locator("#numbers").check();
  await page.locator("#start").fill("12");
  const vector=await make();
  assert.equal(vector.length,1);
  assert.match(vector[0],/^圧縮なし/);
  const link=await page.locator("#download").getAttribute("href");
  await page.locator("#nextSheet").click();
  await page.locator("#position").getByText(/原稿 5ページ/).waitFor();
  await page.locator("#enlarge").check();
  await page.locator("#original").check();
  await page.locator("#position").getByText(/元の原稿/).waitFor();
  await page.locator("#backSheet").click();
  await page.locator("#position").getByText(/原稿 1〜4ページ/).waitFor();
  assert.equal(await page.locator("#download").getAttribute("href"),link);
  const bytes=await saved();
  const result=await PDFDocument.load(Uint8Array.from(bytes));
  assert.equal(result.getPageCount(),2);
  for (const [i,sheet] of result.getPages().entries()) {
    const stream=Buffer.from(decodePDFRawStream(sheet.node.Contents().lookup(0)).decode()).toString();
    assert.match(stream,i===0?/3132/:/3133/);
    assert.equal(stream.match(/\bDo\b/g).length,i===0?4:1);
  }
  await page.locator('[value="custom"]').check();
  assert.equal(await page.locator("#download").getAttribute("href"),null);
  await page.locator("#targetMB").fill("0.01");
  await page.locator("#make").click();
  await page.locator("#status").getByText(/0.1〜50/).waitFor();
  await page.locator("#targetMB").fill("0.1");
  const large=await PDFDocument.create();
  const noisy=await page.evaluate(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=800; canvas.height=1100;
    const ctx=canvas.getContext("2d"), pix=ctx.createImageData(800,1100);
    let seed=17;
    for(let i=0;i<pix.data.length;i++) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      pix.data[i]=i%4===3 ? 255 : seed>>>24;
    }
    ctx.putImageData(pix,0,0);
    return canvas.toDataURL("image/jpeg",.90);
  });
  const photo=await large.embedJpg(noisy);
  for(let i=0;i<5;i++) large.addPage([595,842]).drawImage(photo,{width:595,height:842});
  await pick(await large.save());
  const attempts=await make();
  assert.equal(attempts.length,4);
  const counts=attempts.map(row=>Number(row.match(/（(\d+) バイト）/)[1]));
  assert.ok(counts.every(n=>n>100000));
  assert.match(await page.locator("#download").innerText(),/目標を超え/);
  assert.equal((await saved()).length,Math.min(...counts));
  await page.locator("#file").setInputFiles({name:"broken.pdf",mimeType:"application/pdf",buffer:Buffer.from("broken PDF")});
  await page.locator("#status").getByText(/処理できません|破損/).waitFor();
  assert.equal(await page.locator("#download").getAttribute("href"),null);
};
