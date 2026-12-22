const assert=require("node:assert/strict");
const {readFile}=require("node:fs/promises");
const {PDFDocument,PDFName,PDFRawStream,decodePDFRawStream,rgb}=require("pdf-lib");

module.exports=async page=>{
  const doc=await PDFDocument.create();
  doc.setTitle("SENSITIVE");
  const original=doc.addPage([200,200]);
  // Green is outside the cut. Red is inside but must be erased. Only blue remains.
  for(const [x,color] of [[5,rgb(0,1,0)],[65,rgb(0,0,1)],[110,rgb(1,0,0)]])
    original.drawRectangle({x,y:90,width:20,height:20,color});
  original.drawText("SENSITIVE",{x:110,y:98,size:3});
  await page.locator("#file").setInputFiles({name:"名簿.pdf",mimeType:"application/pdf",buffer:Buffer.from(await doc.save())});
  await page.locator("#cut").waitFor();
  const click=selector=>page.locator(selector).click();
  const set=async (id,n)=>{
    const el=page.locator("#"+id);
    await el.fill(String(n));await el.press("Tab");
  };
  const select=async (l,t,r,b)=>{
    await set("left",l);await set("top",t);await set("right",r);await set("bottom",b);
  };
  await select(50,40,70,60);
  await click("#erase");
  await select(25,25,75,75);
  await click("#cut");
  await set("x",100);
  assert.ok(await page.locator("#make").isDisabled());
  await set("x",10);
  await click("#newSheet");
  assert.ok(await page.locator("#make").isDisabled());
  await page.locator('[value=landscape]').check();
  for(const field of ["name","date","answer"]) await click('[data-field="'+field+'"]');
  await set("x",10);await set("y",10);
  const declined=page.waitForEvent("dialog").then(async dialog=>{
    assert.match(dialog.message(),/重なり/);
    await dialog.dismiss();
  });
  await Promise.all([declined,click("#make")]);
  assert.ok(await page.locator("#download").isHidden());
  await set("y",45);
  for(const width of [320,375,768,1280]) {
    await page.setViewportSize({width,height:900});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  }
  await click("#make");
  const [dl]=await Promise.all([page.waitForEvent("download"),click("#download")]);
  assert.equal(dl.suggestedFilename(),"プリント.pdf");
  const pdf=await PDFDocument.load(await readFile(await dl.path()));
  assert.equal(pdf.getTitle(),undefined);
  assert.deepEqual(pdf.getPages().map(p=>Math.round(p.getWidth())),[595,842]);
  let images=0,blue=0,foreign=0;
  for(const [,obj] of pdf.context.enumerateIndirectObjects()) {
    if(!(obj instanceof PDFRawStream))continue;
    const raw=Buffer.from(decodePDFRawStream(obj).decode());
    if(obj.dict.get(PDFName.of("Subtype"))?.toString()==="/Image") {
      images++;
      assert.equal(raw.length,1488*2105*3);
      if(obj.dict.get(PDFName.of("Width")).asNumber()===1488) {
        for(let i=0;i<raw.length;i+=3) {
          const r=raw[i],g=raw[i+1],b=raw[i+2];
          if(b===255 && r<50 && g<50) blue++;
          if(b!==255 || r!==g) foreign++;
        }
      }
    } else assert.doesNotMatch(raw.toString("latin1"),/SENSITIVE|\bBT\b/);
  }
  assert.equal(images,2);
  assert.ok(blue>500);
  assert.equal(foreign,0);
  await click("#backSheet");
  assert.ok(await page.locator("#download").isVisible());
  await click("#parts button");
  await click("#delete");
  assert.ok(await page.locator("#download").isHidden());
};
