"use strict";
const { PDFDocument, PDFName, PDFRawStream, rgb }=require("pdf-lib");
const assert=require("node:assert/strict");
const {readFile}=require("node:fs/promises");

module.exports=async function checkScan(page){
  const pdf=await PDFDocument.create();
  for(const gray of [238,245]) {
    const p=pdf.addPage([1200,800]);
    p.drawRectangle({width:1200,height:800,color:rgb(gray/255,gray/255,gray/255)});
    for(let y=80;y<740;y+=40)
      p.drawLine({start:{x:100,y},end:{x:1100,y:y+52.4},thickness:3});
  }
  pdf.addPage([200,200]);
  const corner=pdf.addPage([400,400]);
  corner.drawRectangle({x:120,y:120,width:150,height:150});
  await page.locator("#file").setInputFiles({name:"原稿.pdf",mimeType:"application/pdf",buffer:Buffer.from(await pdf.save())});
  await page.locator("[value=after]").check();
  const pixel=()=>page.locator("#sheet").evaluate(c=>Array.from(c.getContext("2d").getImageData(1,1,1,1).data));
  const raw=await pixel();
  for(let i=0;i<2;i++) {
    await page.locator("#shadow").fill("100");
    assert.ok((await pixel())[0]>raw[0]);
    await page.locator("#shadow").fill("0");
    assert.deepEqual(await pixel(),raw);
  }
  await page.locator("#auto").click();
  const angle=Number(await page.locator("#angle").inputValue());
  assert.ok(Math.abs(angle-3)<=.25);
  assert.ok(Number(await page.locator("#left").inputValue())>0);
  await page.locator("#reset").click();
  assert.equal(await page.locator("#angle").inputValue(),"0");
  assert.equal(await page.locator("#right").inputValue(),"100");
  await page.locator("#angle").fill("5");
  await page.locator("#angle").press("Tab");
  await page.locator("#fixed").check();
  page.once("dialog",d=>d.accept());
  await page.locator("#copy").click();
  await page.locator("#pending").waitFor();
  assert.ok(await page.locator("#make").isDisabled());
  await page.locator("#forward").click();
  await page.locator("#make:enabled").waitFor();
  assert.equal(await page.locator("#angle").inputValue(),"5");
  await page.locator("#forward").click();
  await page.locator("#auto").click();
  assert.equal(await page.locator("#angle").inputValue(),"0");
  assert.equal(await page.locator("#bottom").inputValue(),"100");
  await page.locator("#forward").click();
  await page.locator("#auto").click();
  assert.equal(await page.locator("#left").inputValue(),"0");
  await page.locator("#accept").click();
  assert.ok(Number(await page.locator("#left").inputValue())>0);
  await page.locator("[value=bw]").check();
  assert.ok(await page.locator("#binary").isVisible());
  await page.locator("#make").click();
  const [download]=await Promise.all([page.waitForEvent("download"),page.locator("#download").click()]);
  const out=await PDFDocument.load(await readFile(await download.path()));
  assert.equal(out.getPageCount(),4);
  assert.equal(out.getPage(0).getWidth(),1200);
  const filters=[];
  for(const [,obj] of out.context.enumerateIndirectObjects()){
    if(!(obj instanceof PDFRawStream)||obj.dict.get(PDFName.of("Subtype"))?.toString()!=="/Image")continue;
    const w=obj.dict.get(PDFName.of("Width")).asNumber(),h=obj.dict.get(PDFName.of("Height")).asNumber();
    assert.ok(w<=3600 && h<=3600 && w*h<=6000000);
    filters.push(obj.dict.get(PDFName.of("Filter")).toString());
  }
  assert.equal(filters.filter(f=>f==="/DCTDecode").length,3);
  assert.equal(filters.filter(f=>f==="/FlateDecode").length,1);
  await page.locator("[value=original]").check();
  await page.locator("#prev").click();
  await page.locator("#auto:enabled").waitFor();
  assert.ok(await page.locator("#download").isVisible());
  await page.locator("#reset").click();
  assert.ok(await page.locator("#download").isHidden());
};
