"use strict";
const assert=require("node:assert/strict");
const {readFile}=require("node:fs/promises");
const {PDFDocument,PDFRawStream,PDFName}=require("pdf-lib");

module.exports=async function checkCamera(page){
  const input=page.locator("#camera");
  assert.equal(await input.getAttribute("capture"),"environment");
  assert.equal(await input.getAttribute("accept"),"image/*");
  assert.equal(await input.getAttribute("multiple"),null);
  const data=await page.evaluate(()=>{
    const c=document.createElement("canvas");
    c.width=240;c.height=120;
    const ctx=c.getContext("2d");
    ctx.fillStyle="white";ctx.fillRect(0,0,240,120);
    ctx.fillStyle="red";ctx.fillRect(0,0,60,120);
    return c.toDataURL("image/jpeg").split(",")[1];
  });
  const raw=Buffer.from(data,"base64");
  const exif=Buffer.concat([
    // IFD0: orientation = 6 (90 degrees clockwise), plus a synthetic marker.
    Buffer.from("45786966000049492a0008000000010012010300010000000600000000000000","hex"),
    Buffer.from("GPS_MOCK_POSITION")
  ]);
  const withExif=Buffer.concat([raw.subarray(0,2),Buffer.from([255,225,0,exif.length+2]),exif,raw.subarray(2)]);
  const photo={name:"撮影.jpg",mimeType:"image/jpeg",buffer:withExif};
  await page.locator("#file").setInputFiles({name:"横.jpg",mimeType:"image/jpeg",buffer:raw});
  const items=page.locator("#grid li");
  await items.first().waitFor();
  await input.setInputFiles(photo);
  await page.locator("#cancelPhoto").click();
  await page.locator("#capture:enabled").waitFor();
  assert.equal(await items.count(),1);
  await input.setInputFiles({name:"見本.heic",mimeType:"image/heic",buffer:Buffer.from("ftypheic")});
  await page.locator("#status").filter({hasText:"HEIC"}).waitFor();
  assert.equal(await items.count(),1);
  await input.setInputFiles(photo);
  await page.locator("#adjustPhoto[open]").waitFor();
  const preview=page.locator("#photoPreview");
  assert.deepEqual(await preview.evaluate(c=>[c.width,c.height]),[120,240]);
  await page.locator("#photoOptions [name=tone][value=gray]").check();
  const c=await preview.evaluate(c=>Array.from(c.getContext("2d").getImageData(20,20,1,1).data));
  assert.ok(c[0]===c[1] && c[1]===c[2] && c[0]<120);
  await page.locator("#addPhoto").click();
  await items.nth(1).waitFor();
  await page.locator("#make").click();
  const [download]=await Promise.all([page.waitForEvent("download"),page.locator("#download").click()]);
  const pdf=await PDFDocument.load(await readFile(await download.path()));
  assert.deepEqual(pdf.getPages().map(p=>Math.round(p.getWidth())),[842,595]);
  let checked=0;
  for(const [,obj] of pdf.context.enumerateIndirectObjects()){
    if(!(obj instanceof PDFRawStream)||obj.dict.get(PDFName.of("Subtype"))?.toString()!=="/Image")continue;
    checked++;
    const jpg=Buffer.from(obj.contents);
    assert.ok(!jpg.includes(Buffer.from("GPS_MOCK_POSITION"))&&!jpg.includes(Buffer.from("Exif\0\0")));
  }
  assert.equal(checked,2);
};
