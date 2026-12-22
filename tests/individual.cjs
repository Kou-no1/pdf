"use strict";
// All identities, marks, and paper textures here are synthetic.
const assert = require("node:assert/strict");
const {readFile, mkdtemp, writeFile, rm} = require("node:fs/promises");
const {tmpdir} = require("node:os");
const {join} = require("node:path");
const {PDFDocument, PDFName, PDFRawStream, decodePDFRawStream} = require("pdf-lib");
const JSZip = require("jszip");

const id = i => String(i).padStart(2,"0");
const roster = Array.from({length:35},(_,i)=>id(i+1));
const ids = list => list.flatMap(n=>[2*Number(n)-1,2*Number(n)]);

// A seeded A4 scan per page (150 dpi, grey 238 +/- 8). The PDF.js canvas
// factory uses the same canvas backend used by PDF.js in Node.
async function fixture(pageIds, noisy) {
  const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
  const blank=await PDFDocument.create();
  blank.addPage();
  const task=getDocument({data:await blank.save()});
  const {canvasFactory:factory}=await task.promise;
  const w=noisy?1240:248, h=noisy?1754:350;
  const surface=factory.create(w,h);
  const {canvas,context:ctx}=surface;
  const pdf=await PDFDocument.create();
  pdf.setTitle("SYNTHETIC_ORIGINAL_ONLY");
  await pdf.attach(new Uint8Array([1,2,3]),"hidden-sample.txt",{mimeType:"text/plain"});
  try {
    const image=ctx.createImageData(w,h);
    let seed=20261222;
    for (const no of pageIds) {
      if (noisy) {
        const data=image.data;
        for(let i=0; i<data.length; i+=4) {
          seed=(Math.imul(seed,1664525)+1013904223)>>>0;
          data[i]=data[i+1]=data[i+2]=230+Math.floor(seed*17/4294967296);
          data[i+3]=255;
        }
        ctx.putImageData(image,0,0);
      } else {
        ctx.fillStyle="#fff";
        ctx.fillRect(0,0,w,h);
      }
      // Left-to-right 8 bit marker. A swapped side or swapped recipient
      // must fail even if the total number and filenames are correct.
      for(let bit=0; bit<8; bit++) {
        ctx.fillStyle=(no>>(7-bit))&1?"black":"white";
        ctx.fillRect(w*(.05+bit*.05),h*.05,w*.04,h*.04);
      }
      ctx.fillStyle="#222";
      ctx.font="bold "+Math.round(w*.04)+"px sans-serif";
      ctx.fillText("TEST "+id(Math.ceil(no/2))+" / "+(no%2?"A":"B"),w*.05,h*.18);
      const jpg=await pdf.embedJpg(canvas.toDataURL("image/jpeg",.90));
      if (noisy) assert.ok(jpg.embedder.imageData.length>200000,"substantial scan at page "+no);
      const sheet=pdf.addPage(noisy?[595.28,841.89]:[119,168]);
      sheet.drawImage(jpg,{x:0,y:0,...sheet.getSize()});
      sheet.drawText("HIDDEN_SAMPLE_"+no,{x:5,y:5,size:7,opacity:0});
    }
    const bytes=Buffer.from(await pdf.save());
    if (noisy) assert.ok(bytes.length>20*1024**2 && bytes.length<=50*1024**2,
      "The full scan fixture should exercise a substantial input within the 50 MiB limit");
    return {name:"合成個票.pdf",mimeType:"application/pdf",buffer:bytes};
  } finally {
    factory.destroy(surface);
    await task.destroy();
  }
}

async function verifyFile(bytes, expected, noisy) {
  const pdf=await PDFDocument.load(bytes,{updateMetadata:false});
  assert.equal(pdf.getTitle(),undefined);
  assert.equal(pdf.getPageCount(),2);
  let images=0;
  for(const [,obj] of pdf.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    if (String(obj.dict.get(PDFName.of("Subtype")))==="/Image") {
      images++;
      assert.equal(String(obj.dict.get(PDFName.of("Filter"))),"/DCTDecode");
      if(noisy) {
        assert.ok(Math.abs(obj.dict.get(PDFName.of("Width")).asNumber()-1240)<=1);
        assert.ok(Math.abs(obj.dict.get(PDFName.of("Height")).asNumber()-1754)<=1);
      }
    } else {
      const raw=Buffer.from(decodePDFRawStream(obj).decode()).toString("latin1");
      assert.doesNotMatch(raw,/HIDDEN_SAMPLE|SYNTHETIC_ORIGINAL_ONLY|\bBT\b/);
    }
  }
  assert.equal(images,2);
  const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task=getDocument({data:Uint8Array.from(bytes)});
  try {
    const doc=await task.promise;
    assert.equal(await doc.getAttachments(),null);
    for (let side=0;side<2;side++) {
      const sheet=await doc.getPage(side+1);
      assert.equal((await sheet.getAnnotations()).length,0);
      assert.equal((await sheet.getTextContent()).items.length,0);
      const viewport=sheet.getViewport({scale:320/sheet.getViewport({scale:1}).width});
      const surface=doc.canvasFactory.create(Math.ceil(viewport.width),Math.ceil(viewport.height));
      try {
        await sheet.render({canvasContext:surface.context,viewport}).promise;
        let mark=0;
        for(let bit=0;bit<8;bit++) {
          const x=Math.round(viewport.width*(.07+bit*.05)), y=Math.round(viewport.height*.07);
          const value=surface.context.getImageData(x,y,1,1).data[0];
          assert.ok(value<50 || value>205,"mark contrast");
          mark=mark*2+Number(value<128);
        }
        assert.equal(mark,expected[side],"wrong student or page order");
      } finally {
        doc.canvasFactory.destroy(surface);
        sheet.cleanup();
      }
    }
  } finally {await task.destroy();}
}

async function loadSample(page, file) {
  await page.locator("#choose:enabled").waitFor();
  // Use a short-lived synthetic fixture path rather than a 40 MB base64
  // message on the Playwright transport.
  const dir=await mkdtemp(join(tmpdir(),"toolbox-synthetic-"));
  try {
    const path=join(dir,file.name);
    await writeFile(path,file.buffer);
    await page.locator("#file").setInputFiles(path);
    await page.locator("#controls:not([inert]) #roster").waitFor();
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
}

async function paste(page,text) {
  await page.locator("#paste").fill(text);
  await page.locator("#read").click();
}

async function verifyInputs(page) {
  await loadSample(page,await fixture([1,2,3,4],false));
  const csv=buffer=>page.locator("#rosterFile").setInputFiles({name:"名簿.csv",mimeType:"text/csv",buffer});
  await csv(Buffer.from("94d48d862c8e8196bc0d0a30312c8ca9967b","hex"));
  await page.locator("#encoding").filter({hasText:"Shift_JIS"}).waitFor();
  assert.match(await page.locator("#rosterRows").innerText(),/見本/);
  await csv(Buffer.from([0x81]));
  await page.locator("#status").filter({hasText:"文字コード"}).waitFor();
  assert.ok(await page.locator("#work").isHidden());
  for(const text of ["番号\n01\n1","番号\n01\n\n03",'番号\n"01',"番号,不明\n01,X",
    "出席番号,番号\n01,02","番号\t氏名\n01,見本"]) {
    await paste(page,text);
    await page.locator("#status").filter({hasText:"行目"}).waitFor();
    assert.ok(await page.locator("#work").isHidden());
  }
  await csv(Buffer.from('\ufeff番号,氏名\r\n０１,"見本,01"\r\n03,"見本,01"\r\n'));
  await page.locator("#encoding").filter({hasText:"UTF-8"}).waitFor();
  assert.equal(await page.locator("#rosterRows tr").count(),2);
  assert.deepEqual(await page.locator("#rosterRows td:nth-child(2)").allTextContents(),["見本,01","見本,01"]);
  await page.locator("#step").fill("2");
  await page.locator("#exclude").fill("1,1");
  await page.locator("#assign").click();
  await page.locator("#status").filter({hasText:"重複"}).waitFor();
  assert.ok(await page.locator("#allocation").isHidden());
  await page.locator("#exclude").fill("");
  await page.locator("#assign").click();
  await page.locator("#make").click();
  await page.locator("#confirm:enabled").click();
  await page.locator("#confirm:enabled").waitFor();
  assert.ok(await page.locator("#final").isHidden());
  await page.locator("#allocation details summary").click();
  await page.locator("#a").fill("01");
  await page.locator("#b").fill("03");
  await page.locator("#swapPeople").click();
  assert.ok(await page.locator("#review").isHidden());
  assert.ok(await page.locator("#final").isHidden());
  await page.locator("#make").click();
  await page.locator("#confirm:enabled").click();
  await page.locator("#confirm:enabled").waitFor();
  assert.match(await page.locator("#reviewName").innerText(),/03/);
  await page.locator("#confirm").click();
  await page.locator("#final").waitFor();
  await page.locator("#withName").check();
  assert.ok(await page.locator("#final").isHidden());
  assert.equal(await page.locator("#download[href]").count(),0);
}

async function scenario(page, numbers, absent, noisy) {
  const included=numbers.filter(n=>!absent.includes(n));
  const sample=await fixture(ids(included),noisy);
  const started=performance.now();
  await loadSample(page,sample);
  const pasted=numbers.map(n=>n+"\t"+(n==="02"?"<img src=x>../見本":"見本"+(n==="03"?"01":n)));
  await paste(page,["出席番号\t氏名",...pasted].join("\n"));
  const rows=page.locator("#rosterRows tr");
  await page.locator("#work").waitFor();
  assert.equal(await rows.count(),numbers.length);
  assert.equal(await page.locator("#rosterRows img").count(),0);
  assert.equal(await page.locator("#rosterRows input:checked").count(),0);
  assert.equal(await page.locator('[name=dpi]:checked').inputValue(),"150");
  await page.locator("#step").fill("2");
  if (absent.length) {
    await page.locator("#assign").click();
    await page.locator("#status").filter({hasText:"4ページ不足"}).waitFor();
    assert.ok(await page.locator("#allocation").isHidden());
    for (const n of absent) await rows.nth(numbers.indexOf(n)).locator("input").check();
    assert.match(await page.locator("#excludedPeople").innerText(),/2人.*02.*32/);
  }
  await page.locator("#assign").click();
  await page.locator("#make:enabled").waitFor();
  assert.equal(await page.locator("#mapping tr").count(),included.length);
  await page.evaluate(()=>{
    const original=HTMLCanvasElement.prototype.toBlob;
    window.testQuality=[];
    window.sourceMarks=[];
    HTMLCanvasElement.prototype.toBlob=function(callback,mime,quality) {
      if(mime==="image/jpeg") {
        window.testQuality.push(quality);
        let mark=0;
        for (let bit=0;bit<8;bit++) {
          const x=Math.round(this.width*(.07+bit*.05)),y=Math.round(this.height*.07);
          mark=mark*2+Number(this.getContext("2d").getImageData(x,y,1,1).data[0]<128);
        }
        window.sourceMarks.push(mark);
      }
      return original.apply(this,arguments);
    };
  });
  const assigned=performance.now();
  await page.locator("#make").click();
  for (const n of included) {
    await page.locator("#controls:not([inert]) #confirm:enabled").waitFor({timeout:180000});
    if(n===included[0]) assert.deepEqual(await page.evaluate(()=>window.sourceMarks),ids(included),"source rendering before JPEG");
    assert.match(await page.locator("#reviewName").innerText(),new RegExp(n));
    const marks=await page.locator("#proof canvas:visible").evaluateAll(canvases=>canvases.map(canvas=>{
      let no=0;
      for(let bit=0;bit<8;bit++) {
        const x=Math.round(canvas.width*(.07+bit*.05)),y=Math.round(canvas.height*.07);
        const value=canvas.getContext("2d").getImageData(x,y,1,1).data[0];
        no=no*2+Number(value<128);
      }
      return no;
    }));
    assert.deepEqual(marks,ids([n]),"both rendered proof pages must match the active recipient");
    assert.ok(await page.locator("#final").isHidden());
    if (n===included[0]) {
      await page.locator("#zoom").check();
      await page.locator("#zoom").uncheck();
    }
    await page.locator("#confirm").click();
  }
  await page.locator("#final").waitFor();
  if (absent.length) assert.match(await page.locator("#finalExcluded").innerText(),/2人.*02.*32/);
  await page.locator("#zip").click();
  const download=page.locator("#download");
  await download.waitFor({timeout:60000});
  const finished=performance.now();
  assert.deepEqual(await page.evaluate(()=>window.testQuality),Array(included.length*2).fill(.90));
  assert.equal(await page.locator("[data-target]").count(),0);
  const [file]=await Promise.all([page.waitForEvent("download"),download.click()]);
  assert.equal(file.suggestedFilename(),"個別資料.zip");
  const payload=await readFile(await file.path());
  assert.ok(payload.length<=100*1024**2);
  const zip=await JSZip.loadAsync(payload,{checkCRC32:true});
  assert.deepEqual(Object.keys(zip.files).sort(),included.map(n=>"個票_"+n+".pdf"));
  for(const n of included) {
    const entry=zip.file("個票_"+n+".pdf");
    await verifyFile(await entry.async("uint8array"),ids([n]),noisy);
  }
  console.log("P21 verified",JSON.stringify({
    engine:page.context().browser().browserType().name(),noisy,pages:included.length*2,
    people:included.length,inputBytes:sample.buffer.length,zipBytes:payload.length,
    inputToZipMs:Math.round(finished-started),makeToZipMs:Math.round(finished-assigned)
  }));
  await rows.first().locator("input").check();
  assert.ok(await page.locator("#allocation").isHidden());
  assert.ok(await page.locator("#final").isHidden());
  assert.equal(await page.locator("#download[href]").count(),0);
}

module.exports=async function checkIndividual(page,heavy=true) {
  if(!heavy) return scenario(page,["01","02"],[],false);
  await verifyInputs(page);
  await page.reload();
  await scenario(page,roster,["02","32"],false);
  await page.reload();
  await scenario(page,roster,[],true);
};
