"use strict";
const assert = require("node:assert/strict");
const { mkdir, readFile } = require("node:fs/promises");
const { createServer } = require("node:http");
const path = require("node:path");
const { chromium, webkit } = require("playwright");
const { PDFDocument, degrees } = require("pdf-lib");
const JSZip = require("jszip");
const versions = require("../package.json").devDependencies;

const root = path.resolve(__dirname, "..");
const release={};
require("node:vm").runInNewContext(require("node:fs").readFileSync(path.join(root,"offline-assets.js"),"utf8"),{self:release});
const runtime=new Set([...release.release.files.map(([url])=>url),"sw.js","offline-assets.js"]);
const results = path.join(root, "test-results");
const types = {
  ".png":"image/png", ".webmanifest":"application/manifest+json",
  ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml",
  ".mjs": "text/javascript", ".js": "text/javascript"
};

// Use the same subdirectory as Pages. Only serve the application's static assets.
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (!/^\/pdf\/(?:image\/|merge\/|word\/|pages\/|tools\/|print\/|scan\/|individual\/|compare\/|batch\/|worksheet\/|excel\/|mark\/|editor\/|docx\/|photos\/|assets\/)?[a-zA-Z0-9_.-]*$/.test(url.pathname)) {
    return res.writeHead(404).end();
  }
  const file = url.pathname.slice(5) + (url.pathname.endsWith("/") ? "index.html" : "");
  const mime = types[path.extname(file)];
  if (!mime) return res.writeHead(404).end();
  try {
    const body = await readFile(path.join(root, file));
    res.writeHead(200, { "Content-Type": mime + "; charset=utf-8" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});

// All third-party requests, including the module worker, stay inside the test.
function dependencies() {
  const pdfjs = "https://cdn.jsdelivr.net/npm/pdfjs-dist@" + versions["pdfjs-dist"] + "/legacy/build/";
  const jszip = "https://cdn.jsdelivr.net/npm/jszip@" + versions.jszip + "/dist/jszip.min.js";
  const lib = "https://unpkg.com/pdf-lib@" + versions["pdf-lib"] + "/dist/pdf-lib.min.js";
  return new Map([
    ["https://cdn.jsdelivr.net/npm/@tesseract.js-data/jpn_vert@" + versions["@tesseract.js-data/jpn_vert"] + "/4.0.0_best_int/jpn_vert.traineddata.gz",
      require.resolve("@tesseract.js-data/jpn_vert/4.0.0_best_int/jpn_vert.traineddata.gz")],
    ["https://cdn.jsdelivr.net/npm/tesseract.js-core@" + versions["tesseract.js-core"] + "/tesseract-core-lstm.wasm.js",
      require.resolve("tesseract.js-core/tesseract-core-lstm.wasm.js")],
    ["https://cdn.jsdelivr.net/npm/@tesseract.js-data/jpn@" + versions["@tesseract.js-data/jpn"] + "/4.0.0_best_int/jpn.traineddata.gz",
      require.resolve("@tesseract.js-data/jpn/4.0.0_best_int/jpn.traineddata.gz")],
    [pdfjs + "pdf.min.mjs", require.resolve("pdfjs-dist/legacy/build/pdf.min.mjs")],
    [pdfjs + "pdf.worker.min.mjs", require.resolve("pdfjs-dist/legacy/build/pdf.worker.min.mjs")],
    [jszip, require.resolve("jszip/dist/jszip.min.js")],
    [lib, require.resolve("pdf-lib/dist/pdf-lib.min.js")]
  ]);
}

// Synthetic two-page PDF with a black rectangle and a blank portrait page.
function fixture(){
  const stream="0 0 0 rg 20 20 80 20 re f\n";
  const objects=[
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 2 /Kids [3 0 R 5 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << >> /Contents 4 0 R >>",
    "<< /Length "+Buffer.byteLength(stream)+" >>\nstream\n"+stream+"endstream",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 200] /Resources << >> >>"
  ];
  let pdf="%PDF-1.4\n";const offsets=[0];
  objects.forEach((obj,i)=>{offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+" 0 obj\n"+obj+"\nendobj\n"});
  const start=Buffer.byteLength(pdf);
  pdf+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n";
  return Buffer.from(pdf);
}

async function layout(page, capture) {
  for (const width of [1280, 768, 320, 375]) {
    await page.setViewportSize({ width, height: 880 });
    const fits = await page.evaluate(() =>
      document.documentElement.scrollWidth <= document.documentElement.clientWidth
    );
    assert.ok(fits, page.url() + " overflows at " + width + "px");
    if (capture === "merge") {
      const suffix = page.locator(".filename-field > span");
      const singleLine = await suffix.evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length === 1;
      });
      assert.ok(singleLine, ".pdf wraps at " + width + "px");
    }
    // WebKit injects an inline style on screenshot. Keep CSP active in both engines.
    if (capture && width !== 320 && page.context().browser().browserType() === chromium) {
      await page.screenshot({
        path: path.join(results, page.context().browser().browserType().name() + "-" + capture + "-" + width + ".png"),
        fullPage: true, caret: "initial"
      });
    }
  }
}

async function download(page, button, name) {
  const [file] = await Promise.all([page.waitForEvent("download"), button.click()]);
  assert.equal(file.suggestedFilename(), name);
  return readFile(await file.path());
}

async function checkImages(page) {
  assert.ok(await page.locator("#convert").isDisabled());
  await page.locator("#file").setInputFiles({
    name: "sample.pdf", mimeType: "application/pdf", buffer: fixture()
  });
  await page.locator("#convert:enabled").waitFor();
  assert.match(await page.locator("#fileMeta").textContent(), /2ページ/);
  await page.locator('input[name="trim"][value="0"]').check();
  await page.locator("#convert").click();
  await page.locator("#download:enabled").waitFor();
  assert.ok(await page.locator("#resultTitle").evaluate(el => document.activeElement === el && el.getBoundingClientRect().top < innerHeight));
  assert.equal(await page.locator("#grid .card").count(), 2);
  assert.match(await page.locator(".carddetails .fine").first().textContent(), /600 × 300 px/);
  await layout(page);

  const png = await download(page, page.locator(".cardbuttons button").first(), "sample_01.png");
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.readUInt32BE(16), 600);
  assert.equal(png.readUInt32BE(20), 300);
  await page.locator(".thumb").first().click();
  await page.locator("#preview").waitFor();
  await page.waitForFunction(() => {
    const img = document.getElementById("previewImage");
    return img.complete && img.naturalWidth === 600 && img.naturalHeight === 300;
  });
  await page.locator("#previewImage").evaluate(img => img.decode());
  await page.locator("#closePreview").click();

  const zip = await JSZip.loadAsync(await download(page, page.locator("#download"), "sample_images.zip"));
  assert.deepEqual(Object.keys(zip.files).sort(), ["sample_01.png", "sample_02.png"]);
  assert.deepEqual(await zip.file("sample_01.png").async("nodebuffer"), png);
  assert.equal((await zip.file("sample_02.png").async("nodebuffer")).readUInt32BE(16), 300);

  await page.locator('input[name="scope"][value="range"]').check();
  await page.locator("#range").fill("2");
  await page.locator('input[name="format"][value="jpeg"]').check();
  await page.locator("#convert").click();
  await page.locator("#download:enabled").waitFor();
  assert.equal(await page.locator("#grid .card").count(), 1);
  const jpeg = await download(page, page.locator("#download"), "sample_02.jpg");
  assert.equal(jpeg.readUInt16BE(0), 0xffd8);
  await page.locator("#clear").click();
  await page.locator("#results").waitFor({ state: "hidden" });
}

// One blank page made with PdfWriter.encrypt("sample-only"). No user files.
async function checkPassword(page) {
  const protectedPdf = {name:"locked.pdf", mimeType:"application/pdf", buffer:Buffer.from(
    "JVBERi0xLjMKJeLjz9MKMSAwIG9iago8PAovUHJvZHVjZXIgPDFjNTUzZDZiNWY+Cj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9UeXBlIC9QYWdlcwovQ291bnQgMQovS2lkcyBbIDQgMCBSIF0KPj4KZW5kb2JqCjMgMCBvYmoKPDwKL1R5cGUgL0NhdGFsb2cKL1BhZ2VzIDIgMCBSCj4+CmVuZG9iago0IDAgb2JqCjw8Ci9UeXBlIC9QYWdlCi9SZXNvdXJjZXMgPDwKPj4KL01lZGlhQm94IFsgMC4wIDAuMCAxMDAgMjAwIF0KL1BhcmVudCAyIDAgUgo+PgplbmRvYmoKNSAwIG9iago8PAovViAyCi9SIDMKL0xlbmd0aCAxMjgKL1AgNDI5NDk2NzI5MgovRmlsdGVyIC9TdGFuZGFyZAovTyA8ZDU5YjgxMjJkMzdmOTE4YTNlMDk3ZWRmZWQ2NmNlOWUwYzBlOTQyYTFiMjc5OWRhM2NlOTg1MjNiZWZlZTdlMT4KL1UgPGE4YzU2ZDBkYmY3ZGE5NWQ0Mjg0Y2ViZGRlOTI2OGFjMjhiZjRlNWU0ZTc1OGE0MTY0MDA0ZTU2ZmZmYTAxMDg+Cj4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMTUgMDAwMDAgbiAKMDAwMDAwMDA1OSAwMDAwMCBuIAowMDAwMDAwMTE4IDAwMDAwIG4gCjAwMDAwMDAxNjcgMDAwMDAgbiAKMDAwMDAwMDI2MSAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9TaXplIDYKL1Jvb3QgMyAwIFIKL0luZm8gMSAwIFIKL0lEIFsgPDMyNjMzMDM2MzQzNzYxMzMzNTY1NjI2NjM5NjIzNTY1MzczNTMwMzIzMzYzMzg2MjY2MzIzOTYyMzIzOTYyMzg+IDwzMjYzMzAzNjM0Mzc2MTMzMzU2NTYyNjYzOTYyMzU2NTM3MzUzMDMyMzM2MzM4NjI2NjMyMzk2MjMyMzk2MjM4PiBdCi9FbmNyeXB0IDUgMCBSCj4+CnN0YXJ0eHJlZgo0NzYKJSVFT0YK", "base64")};
  const input = page.locator("#password");
  for (const action of ["escape", "cancel", "retry"]) {
    await page.locator("#choose:enabled").waitFor();
    await page.locator("#file").setInputFiles(protectedPdf);
    await page.locator("#unlock[open], #status.error").first().waitFor();
    assert.ok(await input.evaluate(el => el.type === "password" && el === document.activeElement), action + " " + await page.locator("#status").textContent());
    await input.fill("incorrect");
    if (action === "retry") {
      await input.press("Enter");
      await page.getByText(/違います/).waitFor();
      assert.equal(await input.inputValue(), "");
      await page.keyboard.type("sample-only");
      await page.keyboard.press("Enter");
      await page.locator("#convert:enabled").waitFor();
    } else {
      if (action === "escape") await page.keyboard.press("Escape");
      else await page.locator("#dismiss").click();
      await page.getByText("読み込みを中止しました。").waitFor();
      assert.ok(await page.locator("#convert").isDisabled());
    }
    assert.equal(await input.inputValue(), "");
    assert.ok(await page.locator("#unlock").isHidden());
  }
  await page.locator("#clear").click();
}

async function checkMerge(page) {
  const attachment = await PDFDocument.create();
  attachment.addPage([420, 297]).setRotation(degrees(90));
  const files = page.locator("#file-input");
  assert.ok(await page.locator("#merge").isDisabled());
  await page.locator("#choose:enabled").waitFor();
  await files.setInputFiles([
    { name: "10_添付.pdf", mimeType: "application/pdf", buffer: Buffer.from(await attachment.save()) },
    { name: "2_本文.pdf", mimeType: "application/pdf", buffer: fixture() }
  ]);
  await page.locator("#merge:enabled").waitFor();
  assert.equal(await page.locator("#total-pages").textContent(), "3");
  const names = page.locator(".file-name");
  for (const [action, first] of [["down","2_本文.pdf"], ["up","10_添付.pdf"]]) {
    const button = page.locator('[data-action="' + action + '"]:enabled').first();
    await button.focus();
    await page.keyboard.press("Space");
    assert.equal(await names.first().textContent(), first);
  }
  await page.locator("#sort").click();
  assert.deepEqual(await page.locator(".file-name").allTextContents(), ["2_本文.pdf", "10_添付.pdf"]);
  await layout(page);
  await page.locator("#output-name").fill("学年/資料.PDF");
  await page.locator("#merge").click();
  await page.locator("#result").waitFor();
  const merged = await PDFDocument.load(await download(page, page.locator("#download"), "学年_資料.pdf"));
  const editor = await passTo(page,"pages");
  await editor.locator("#grid li").nth(2).waitFor();
  await editor.close();
  assert.deepEqual(merged.getPages().map(p => [p.getWidth(), p.getHeight(), p.getRotation().angle]), [
    [200, 100, 0], [100, 200, 0], [420, 297, 90]
  ]);

  await files.setInputFiles({ name: "bad.pdf", mimeType: "application/pdf", buffer: Buffer.from("invalid") });
  await page.locator(".file-row.error").waitFor();
  assert.ok(await page.locator("#result").isHidden());
  assert.ok(await page.locator("#merge").isDisabled());
  await page.getByRole("button", { name: "削除 bad.pdf" }).click();
  await page.locator("#merge:enabled").waitFor();
  const literal = "<img src=x onerror=alert(1)>.pdf";
  await files.setInputFiles({name:literal, mimeType:"application/pdf", buffer:fixture()});
  await page.locator("#merge:enabled").waitFor();
  assert.equal(await names.last().textContent(), literal);
  assert.equal(await page.locator("#file-list img").count(), 0);
  for (const accept of [false,true]) {
    let message;
    page.once("dialog", async dialog => {
      message = dialog.message();
      if (accept) await dialog.accept();
      else await dialog.dismiss();
    });
    await page.locator("#clear").click();
    assert.match(message, /すべて削除/);
    assert.equal(await names.count(), accept ? 0 : 3);
  }
}

async function passTo(page, tool) {
  const opened = page.context().waitForEvent("page");
  await page.locator('#next button[data-target="'+tool+'"]').click();
  const next = await opened;
  await next.waitForURL(new RegExp("/"+tool+"/"));
  return next;
}

async function checkPages(page) {
  await page.locator("#file").setInputFiles({name:"教材.pdf",mimeType:"application/pdf",buffer:fixture()});
  await page.locator("#grid li").first().waitFor();
  await layout(page,"pages-loaded");
  await page.locator("#range").fill("２");
  await page.locator("#apply").click();
  await page.locator("#rotate").click();
  await page.locator('[data-move="prev"]:enabled').first().click();
  await page.locator("#extract").click();
  const extract=await PDFDocument.load(await download(page,page.locator("#download"),"教材_抽出.pdf"));
  assert.equal(extract.getPageCount(),1);
  assert.equal(extract.getPage(0).getRotation().angle,90);
  await page.locator("#remove").click();
  assert.equal(await page.locator("#grid li").count(),1);
  assert.ok(await page.locator("#result").isHidden());
  await page.locator("#undo").click();
  await page.locator("summary").click();
  await page.locator("#split").click();
  const zip=await JSZip.loadAsync(await download(page,page.locator("#download"),"教材_分割.zip"));
  assert.equal(Object.keys(zip.files).length,2);
  const part=await PDFDocument.load(await zip.file("教材_001.pdf").async("nodebuffer"));
  assert.equal(part.getPage(0).getWidth(),100);
  await page.locator("#make").click();
  const edited=await PDFDocument.load(await download(page,page.locator("#download"),"教材_編集.pdf"));
  assert.deepEqual(edited.getPages().map(p=>p.getWidth()),[100,200]);
  const docx=await passTo(page,"docx");
  await docx.locator("#work").waitFor();
  assert.equal(await docx.locator("#status").textContent(),"教材_編集.pdf");
  await docx.close();
  const merge=await passTo(page,"merge");
  await merge.locator(".file-row.ready").waitFor();
  assert.equal(await merge.locator("#total-pages").textContent(),"2");
  await merge.close();
}

async function checkPhotos(page) {
  const inputs=await page.evaluate(()=>["png","jpeg"].map((type,i)=>{
    const c=document.createElement("canvas");
    c.width=i?120:60;c.height=i?60:120;
    c.getContext("2d").fillRect(0,0,40,30);
    return c.toDataURL("image/"+type).split(",")[1];
  }));
  await page.locator("#file").setInputFiles(inputs.map((b,i)=>({
    name:i?"横.jpg":"縦.png",mimeType:i?"image/jpeg":"image/png",buffer:Buffer.from(b,"base64")
  })));
  await page.locator("#grid li").nth(1).waitFor();
  await layout(page,"photos-loaded");
  await page.locator("#make").click();
  const pdf=await PDFDocument.load(await download(page,page.locator("#download"),"写真.pdf"));
  assert.deepEqual(pdf.getPages().map(p=>Math.round(p.getWidth())),[595,842]);
  const image=await passTo(page,"image");
  await image.locator("#convert:enabled").waitFor();
  await image.locator("#convert").click();
  await image.locator("#download:enabled").waitFor();
  const photos=await passTo(image,"photos");
  await photos.locator("#grid li").nth(1).waitFor();
  await photos.close();
  await image.close();
}

function japaneseSample() {
  return Buffer.from("JVBERi0xLjMKJZOMi54gUmVwb3J0TGFiIEdlbmVyYXRlZCBQREYgZG9jdW1lbnQgKG9wZW5zb3VyY2UpCjEgMCBvYmoKPDwKL0YxIDIgMCBSIC9GMiAzIDAgUgo+PgplbmRvYmoKMiAwIG9iago8PAovQmFzZUZvbnQgL0hlbHZldGljYSAvRW5jb2RpbmcgL1dpbkFuc2lFbmNvZGluZyAvTmFtZSAvRjEgL1N1YnR5cGUgL1R5cGUxIC9UeXBlIC9Gb250Cj4+CmVuZG9iagozIDAgb2JqCjw8Ci9CYXNlRm9udCAvSGVpc2VpTWluLVczIC9EZXNjZW5kYW50Rm9udHMgWyA8PAovQmFzZUZvbnQgL0hlaXNlaU1pbi1XMyAvQ0lEU3lzdGVtSW5mbyA8PAovT3JkZXJpbmcgKEphcGFuMSkgL1JlZ2lzdHJ5IChBZG9iZSkgL1N1cHBsZW1lbnQgMgo+PiAvRFcgMTAwMCAvRm9udERlc2NyaXB0b3IgPDwKL0FzY2VudCA3MjMgL0NhcEhlaWdodCA3MDkgL0Rlc2NlbnQgLTI0MSAvRmxhZ3MgNiAvRm9udEJCb3ggWyAtMTIzIC0yNTcgMTAwMSA5MTAgXSAvRm9udE5hbWUgL0hlaXNlaU1pbi1XMyAKICAvSXRhbGljQW5nbGUgMCAvU3RlbVYgNjkgL1R5cGUgL0ZvbnREZXNjcmlwdG9yIC9YSGVpZ2h0IDQ1MAo+PiAvU3VidHlwZSAvQ0lERm9udFR5cGUwIC9UeXBlIC9Gb250IAogIC9XIFsgMSBbIDI1MCAzMzMgNDA4IDUwMCBdIDUgWyA1MDAgODMzIDc3OCAxODAgMzMzIF0gMTAgWyAzMzMgNTAwIDU2NCAyNTAgMzMzIDI1MCAyNzggNTAwIF0gMTggMjYgNTAwIDI3IAogIDI4IDI3OCAyOSAzMSA1NjQgMzIgWyA0NDQgOTIxIDcyMiA2NjcgXSAzNiBbIDY2NyA3MjIgNjExIDU1NiA3MjIgXSA0MSAKICBbIDcyMiAzMzMgMzg5IDcyMiA2MTEgODg5IDcyMiBdIDQ4IFsgNzIyIDU1NiA3MjIgNjY3IDU1NiA2MTEgNzIyIF0gNTUgWyA3MjIgOTQ0IDcyMiBdIDU4IFsgNzIyIDYxMSAzMzMgNTAwIDMzMyA0NjkgNTAwIDMzMyA0NDQgNTAwIAogIDQ0NCA1MDAgNDQ0IDMzMyA1MDAgXSA3MyBbIDUwMCAyNzggXSA3NSAKICBbIDI3OCA1MDAgMjc4IDc3OCA1MDAgXSA4MCA4MiA1MDAgODMgWyAzMzMgMzg5IDI3OCA1MDAgXSA4NyBbIDUwMCA3MjIgNTAwIF0gOTAgWyA1MDAgNDQ0IDQ4MCAyMDAgNDgwIDMzMyBdIAogIDk3IFsgMjc4IF0gOTkgWyAyMDAgXSAxMDEgWyAzMzMgNTAwIF0gMTAzIFsgNTAwIDE2NyBdIDEwNyBbIDUwMCBdIAogIDEwOSBbIDUwMCAzMzMgXSAxMTEgWyAzMzMgNTU2IF0gMTEzIFsgNTU2IDUwMCBdIDExNyBbIDI1MCBdIDExOSBbIDM1MCAzMzMgNDQ0IF0gCiAgMTIzIFsgNTAwIF0gMTI2IFsgNDQ0IDMzMyBdIDEyOCAxMzcgMzMzIDEzOCBbIDEwMDAgODg5IDI3NiA2MTEgNzIyIDg4OSAzMTAgNjY3IDI3OCBdIDE0NyAKICBbIDI3OCA1MDAgNzIyIDUwMCA1NjQgNzYwIDU2NCA3NjAgXSAxNTcgMTU4IDMwMCAxNTkgWyA1MDAgMzAwIDc1MCBdIDE2MiAxNjMgNzUwIDE2NCAKICAxNjkgNzIyIDE3MCBbIDY2NyA2MTEgXSAxNzIgMTc0IDYxMSAxNzUgMTc4IDMzMyAKICAxNzkgMTg1IDcyMiAxODcgMTkxIDcyMiAxOTIgWyA1NTYgNDQ0IF0gMTk0IDIwMyAKICA0NDQgMjA0IDIwNyAyNzggMjA4IDIxNCA1MDAgMjE2IDIyMiA1MDAgCiAgMjIzIFsgNTU2IDcyMiA2MTEgNTAwIDM4OSA5ODAgNDQ0IF0gMjMxIFsgNTAwIF0gMzIzIFsgNTAwIF0gMzI1IFsgNTAwIF0gMzI3IDM4OSAKICA1MDAgXQo+PiBdIC9FbmNvZGluZyAvVW5pSklTLVVDUzItSCAvTmFtZSAvRjIgL1N1YnR5cGUgL1R5cGUwIC9UeXBlIC9Gb250Cj4+CmVuZG9iago0IDAgb2JqCjw8Ci9Db250ZW50cyA4IDAgUiAvTWVkaWFCb3ggWyAwIDAgMzAwIDgwIF0gL1BhcmVudCA3IDAgUiAvUmVzb3VyY2VzIDw8Ci9Gb250IDEgMCBSIC9Qcm9jU2V0IFsgL1BERiAvVGV4dCAvSW1hZ2VCIC9JbWFnZUMgL0ltYWdlSSBdCj4+IC9Sb3RhdGUgMCAvVHJhbnMgPDwKCj4+IAogIC9UeXBlIC9QYWdlCj4+CmVuZG9iago1IDAgb2JqCjw8Ci9QYWdlTW9kZSAvVXNlTm9uZSAvUGFnZXMgNyAwIFIgL1R5cGUgL0NhdGFsb2cKPj4KZW5kb2JqCjYgMCBvYmoKPDwKL0F1dGhvciAoYW5vbnltb3VzKSAvQ3JlYXRpb25EYXRlIChEOjIwMDAwMTAxMDAwMDAwKzAwJzAwJykgL0NyZWF0b3IgKGFub255bW91cykgL0tleXdvcmRzICgpIC9Nb2REYXRlIChEOjIwMDAwMTAxMDAwMDAwKzAwJzAwJykgL1Byb2R1Y2VyIChSZXBvcnRMYWIgUERGIExpYnJhcnkgLSBcKG9wZW5zb3VyY2VcKSkgCiAgL1N1YmplY3QgKHVuc3BlY2lmaWVkKSAvVGl0bGUgKHVudGl0bGVkKSAvVHJhcHBlZCAvRmFsc2UKPj4KZW5kb2JqCjcgMCBvYmoKPDwKL0NvdW50IDEgL0tpZHMgWyA0IDAgUiBdIC9UeXBlIC9QYWdlcwo+PgplbmRvYmoKOCAwIG9iago8PAovRmlsdGVyIFsgL0FTQ0lJODVEZWNvZGUgL0ZsYXRlRGVjb2RlIF0gL0xlbmd0aCAxNDEKPj4Kc3RyZWFtCkdhcj8oWW1RK0smNENsW0BTLmw+Mm5OXyooUXA5MEcmQSpRK1ImaWxoRllMTCJwWDU3bUxVUCJWZ2dYNTIiWV48IWFFSW03RyVodVglazovVGw6R1dqYVNEJidZTjhJbEllJCleWGUrdVU8ZyY+TV9jWVxhZExPNlVjQjY9XmZGUTlHIzk5SCUzXCh+PmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDkKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDYxIDAwMDAwIG4gCjAwMDAwMDAxMDIgMDAwMDAgbiAKMDAwMDAwMDIwOSAwMDAwMCBuIAowMDAwMDAxNzEyIDAwMDAwIG4gCjAwMDAwMDE5MDQgMDAwMDAgbiAKMDAwMDAwMTk3MiAwMDAwMCBuIAowMDAwMDAyMjMzIDAwMDAwIG4gCjAwMDAwMDIyOTIgMDAwMDAgbiAKdHJhaWxlcgo8PAovSUQgCls8MWMxNzgxOThmYmRmYTUxYjI1OTk1ZDg5ZDQxMDIwNDM+PDFjMTc4MTk4ZmJkZmE1MWIyNTk5NWQ4OWQ0MTAyMDQzPl0KJSBSZXBvcnRMYWIgZ2VuZXJhdGVkIFBERiBkb2N1bWVudCAtLSBkaWdlc3QgKG9wZW5zb3VyY2UpCgovSW5mbyA2IDAgUgovUm9vdCA1IDAgUgovU2l6ZSA5Cj4+CnN0YXJ0eHJlZgoyNTIzCiUlRU9GCg==","base64");
}

async function checkDocx(page) {
  const file = page.locator("#file");
  const convert = page.locator("#convert");
  const save = page.locator("#download");
  await file.setInputFiles({name:"国語.pdf",mimeType:"application/pdf",buffer:japaneseSample()});
  await convert.click();
  await save.waitFor();
  const doc = await JSZip.loadAsync(await download(page,save,"国語.docx"));
  assert.match(await doc.file("word/document.xml").async("text"),/日本語の学習資料/);
  await layout(page,"docx-ready");
  await page.locator("#range").fill("2");
  assert.ok(await save.isHidden());
  await convert.click();
  await page.getByText(/範囲で指定/).waitFor();
  await file.setInputFiles({name:"図.pdf",mimeType:"application/pdf",buffer:fixture()});
  await convert.click();
  await save.waitFor();
  assert.match(await page.locator("#summary").textContent(),/画像 2ページ/);
  const mixed = await JSZip.loadAsync(await download(page,save,"図.docx"));
  assert.ok(mixed.file("word/media/page2.jpg"));
  assert.match(await mixed.file("word/document.xml").async("text"), /w:pageBreakBefore/);
  await page.locator("#visual").check();
  await page.locator("#range").fill("１");
  await convert.click();
  await save.waitFor();
  const one = await JSZip.loadAsync(await download(page,save,"図.docx"));
  assert.equal((await one.file("word/media/page1.jpg").async("nodebuffer")).readUInt16BE(0),0xffd8);
  assert.equal(one.file("word/media/page2.jpg"),null);
  await file.setInputFiles({name:"破損.pdf",mimeType:"application/pdf",buffer:Buffer.from("invalid")});
  await convert.click();
  await page.getByText(/PDFを開けません/).waitFor();
  assert.ok(await save.isHidden());
}

async function checkOCR(page) {
  const pdf = await PDFDocument.create();
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 400;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0,0,1200,400);
    ctx.font = '64px "Noto Sans CJK JP", sans-serif';
    ctx.fillStyle = "black";
    ctx.fillText("日本語の学習資料", 100,150);
    ctx.fillText("今日は学校で勉強します。", 100,280);
    return canvas.toDataURL();
  });
  const img = await pdf.embedPng(png);
  pdf.addPage([360,120]).drawImage(img,{width:360,height:120});
  pdf.addPage([360,120]);
  await page.locator("#file").setInputFiles({name:"原稿.pdf",mimeType:"application/pdf",buffer:Buffer.from(await pdf.save())});
  await page.locator("#ocr").check();
  const run = page.locator("#convert");
  await run.click();
  await page.locator("#cancel").click();
  await page.getByText("読み取りを中止しました。").waitFor();
  await run.click();
  await page.locator("#review").waitFor({timeout:60000}).catch(async e => {
    throw Error(await page.locator("#status").textContent(), {cause:e});
  });
  const first = page.locator("#page-1");
  const text = await first.inputValue();
  console.log("Japanese scan",text);
  assert.match(text,/日本語/);
  assert.equal(await page.locator("#page-2").inputValue(),"");
  await layout(page,"ocr-review");
  await first.fill("日本語の学習資料 & 訂正済み");
  await page.locator("#create").click();
  const save = page.locator("#download");
  const doc = await JSZip.loadAsync(await download(page,save,"原稿.docx"));
  assert.match(await doc.file("word/document.xml").async("text"),/日本語の学習資料 &amp; 訂正済み/);
  assert.ok(doc.file("word/media/page2.jpg"));
  assert.equal(doc.file("word/media/page1.jpg"),null);
  await first.fill("修正");
  assert.ok(await save.isHidden());
  await page.locator("#text").check();
  assert.equal(await page.locator("#drafts textarea").count(),0);
}

async function checkPrint(page) {
  const sample=await PDFDocument.create();
  const png=await page.evaluate(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=900;
    canvas.height=1200;
    const ctx=canvas.getContext("2d");
    ctx.fillStyle="white";
    ctx.fillRect(0,0,900,1200);
    for (let i=0;i<900;i++) {
      ctx.fillStyle="hsl("+i+" 50% 50%)";
      ctx.fillRect(i,i,1,150);
    }
    return canvas.toDataURL();
  });
  const img=await sample.embedPng(png);
  sample.addPage([180,240]).drawImage(img,{width:180,height:240});
  const input=Buffer.from(await sample.save());
  await page.locator("#file").setInputFiles({name:"画像.pdf",mimeType:"application/pdf",buffer:input});
  await page.locator('[value="small"]').check();
  await page.locator("#make").click();
  const small=await download(page,page.locator("#download"),"画像_印刷.pdf");
  assert.ok(small.length<input.length);
  await page.locator('[value="none"]').check();
  await page.locator("#file").setInputFiles({name:"配布.pdf",mimeType:"application/pdf",buffer:fixture()});
  await page.locator('[value="two"]').check();
  await page.locator("#numbers").check();
  await page.locator("#start").fill("12");
  await page.locator("#start").blur();
  await layout(page,"print-ready");
  for (const [mode,quality,w,h,count] of [["two","none",1191,842,1],["four","normal",595,842,1],["one","small",200,100,2]]) {
    await page.locator('[value="'+mode+'"]').check();
    await page.locator('[value="'+quality+'"]').check();
    await page.locator("#make").click();
    const out=await PDFDocument.load(await download(page,page.locator("#download"),"配布_印刷.pdf"));
    assert.equal(out.getPageCount(),count);
    assert.equal(Math.round(out.getPage(0).getWidth()),w);
    assert.equal(Math.round(out.getPage(0).getHeight()),h);
    if (quality==="none") {
      const {decodePDFRawStream}=require("pdf-lib");
      const streams=out.getPage(0).node.Contents();
      const content=Buffer.from(decodePDFRawStream(streams.lookup(0)).decode()).toString();
      assert.match(content,/3132/); // start number 12
    }
  }
}

async function checkMark(page) {
  const src=await PDFDocument.create();
  src.setTitle("SENSITIVE");
  const sheet=src.addPage([300,180]);
  sheet.drawText("SENSITIVE",{x:95,y:85,size:14});
  src.addPage([300,180]);
  await page.locator("#file").setInputFiles({name:"名簿.pdf",mimeType:"application/pdf",buffer:Buffer.from(await src.save())});
  await page.locator("#canvas").waitFor();
  await layout(page,"mark-ready");
  await page.setViewportSize({width:1000,height:1000});
  await page.locator("#zoom").check();
  await page.locator('[value="pan"]').check();
  await page.locator("#canvas").click();
  assert.ok(await page.locator("#make").isDisabled());
  await page.locator("#zoom").uncheck();
  for (const pen of ["circle","arrow","highlight","text","black"]) {
    await page.locator('[value="'+pen+'"]').check();
    if (pen==="text") await page.locator("#caption").fill("確認");
    const canvas=page.locator("#canvas");
    await canvas.scrollIntoViewIfNeeded();
    const box=await canvas.boundingBox();
    await page.mouse.move(box.x+box.width*.2,box.y+box.height*.3);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width*.8,box.y+box.height*.7);
    await page.mouse.up();
  }
  await page.locator("#undo").click();
  assert.match(await page.locator("#count").innerText(),/黒塗り0件/);
  await page.locator("#redo").click();
  await page.locator("#nextPage").click();
  await page.locator("#prev:enabled").click();
  await page.locator("#make").click();
  await page.locator("#confirmProof:enabled").click();
  await page.locator("#confirmProof:enabled").click();
  const bytes=await download(page,page.locator("#download"),"黒塗り済み.pdf");
  const out=await PDFDocument.load(bytes);
  assert.equal(out.getPageCount(),2);
  assert.equal(out.getTitle(),undefined);
  const {PDFName,decodePDFRawStream,PDFRawStream}=require("pdf-lib");
  let images=0;
  for (const [,obj] of out.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const raw=Buffer.from(decodePDFRawStream(obj).decode());
    if (obj.dict.get(PDFName.of("Subtype"))?.toString()==="/Image") {
      if (images++===0) {
        const w=obj.dict.get(PDFName.of("Width")).asNumber();
        const h=obj.dict.get(PDFName.of("Height")).asNumber();
        assert.equal(raw.length,w*h*3);
        for (let y=Math.ceil(h*.32);y<h*.68;y++)
          assert.ok(raw.subarray((y*w+Math.ceil(w*.22))*3,(y*w+Math.floor(w*.78))*3).every(v=>v===0));
        assert.equal(raw[0],255);
      }
    } else {
      assert.doesNotMatch(raw.toString("latin1"),/SENSITIVE|53454E534954495645|\bBT\b/i);
    }
  }
  assert.equal(images,2);
}

async function checkExcel(page) {
  const source=await PDFDocument.create();
  const sheet=source.addPage([360,160]);
  for (const x of [20,180,340]) sheet.drawLine({start:{x,y:20},end:{x,y:140},thickness:2});
  for (const y of [20,80,140]) sheet.drawLine({start:{x:20,y},end:{x:340,y},thickness:2});
  for (const [x,y,text] of [[40,103,"Name"],[200,103,"ID"],[40,43,"Test"],[200,43,"001"]])
    sheet.drawText(text,{x,y,size:16});
  await page.locator("#file").setInputFiles({name:"資料.pdf",mimeType:"application/pdf",buffer:Buffer.from(await source.save())});
  await page.locator("#read").click();
  const first=page.getByLabel("A1",{exact:true});
  await first.waitFor();
  assert.equal(await first.inputValue(),"Name");
  assert.equal(await page.getByLabel("B2",{exact:true}).inputValue(),"001");
  await layout(page,"excel-ready");
  await first.fill("=1+2&<");
  await page.locator("#make").click();
  const zip=await JSZip.loadAsync(await download(page,page.locator("#download"),"資料_表.xlsx"));
  const xml=await zip.file("xl/worksheets/sheet1.xml").async("text");
  assert.match(xml,/=1\+2&amp;&lt;/);
  assert.doesNotMatch(xml,/<f>/);
  await page.locator("#addRow").click();
  assert.ok(await page.locator("#download").isHidden());
  await page.locator('[value="scan"]').check();
  await page.locator("#read").click();
  await first.waitFor();
  assert.equal(await page.locator("#shape").textContent(),"2行 × 2列");
}

async function verticalScan(page) {
  const source=await PDFDocument.create();
  const png=await page.evaluate(()=>{
    const c=document.createElement("canvas");
    c.width=270;c.height=960;
    const ctx=c.getContext("2d");
    ctx.fillStyle="white";
    ctx.fillRect(0,0,270,960);
    ctx.font='72px "Noto Sans CJK JP",sans-serif';
    ctx.fillStyle="black";
    Array.from("日本語の学習資料").forEach((glyph,i)=>ctx.fillText(glyph,96,130+90*i));
    return c.toDataURL();
  });
  const image=await source.embedPng(png);
  source.addPage([81,288]).drawImage(image,{width:81,height:288});
  await page.locator("#file").setInputFiles({name:"縦.pdf",mimeType:"application/pdf",buffer:Buffer.from(await source.save())});
  await page.locator("#ocr").check();
  await page.locator("#vertical").check();
  await page.locator("#convert").click();
  await page.locator("#page-1").waitFor({timeout:45000});
  const text=await page.locator("#page-1").inputValue();
  console.log("Vertical scan",text);
  assert.match(text.replace(/\s/g,""),/日本語/);
}


async function checkWord(page) {
  assert.equal(await page.locator("iframe,a[href^=https]").count(),0);
  const zip=new JSZip();
  zip.file("word/document.xml",`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="urn:rel" xmlns:a="urn:drawing"><w:body>
    <w:p><w:r><w:t>日本語の学習資料</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>氏名</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>番号</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    <w:p><w:r><w:br w:type="page"/><w:drawing><a:blip r:embed="i"/></w:drawing><w:drawing><a:blip r:embed="remote"/></w:drawing></w:r></w:p>
  </w:body></w:document>`);
  zip.file("word/_rels/document.xml.rels",'<Relationships><Relationship Id="i" Target="media/p.png"/><Relationship Id="remote" TargetMode="External" Target="https://example.invalid/private"/></Relationships>');
  zip.file("word/media/p.png",await readFile(path.join(root,"assets/icon-192.png")));
  const input={name:"教材.docx",mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",buffer:await zip.generateAsync({type:"nodebuffer"})};
  const file=page.locator("#file");
  await file.setInputFiles([input,{...input,name:"資料.docx"}]);
  await page.locator("#result").waitFor();
  await layout(page,"word-ready");
  assert.equal(await page.locator("#list button").count(),2);
  await page.locator("#forward").click();
  assert.match(await page.locator("#page").textContent(),/2 \/ 2/);
  await page.locator("#list button").last().click();
  const pdf=await PDFDocument.load(await download(page,page.locator("#download"),"資料.pdf"));
  assert.equal(pdf.getPageCount(),2);
  await file.setInputFiles({...input,name:"旧形式.doc"});
  assert.ok(await page.locator("#result").isHidden());
  await file.setInputFiles({...input,buffer:Buffer.from("broken")});
  await page.getByText(/変換できません/).waitFor();
}

async function checkOffline(page) {
  const url = "https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js";
  await page.route(url, route => route.abort());
  await page.reload();
  await page.locator("#reload").waitFor();
  for (const id of ["choose","file-input","merge"])
    assert.ok(await page.locator("#" + id).isDisabled());
  await page.unroute(url);
  await page.locator("#reload").click();
  await page.locator("#choose:enabled").waitFor();
  assert.ok(await page.locator("#reload").isHidden());
}

async function smoke(engine) {
  const cdn = dependencies();
  const errors = [];
  await mkdir(results, { recursive: true });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const home = "http://127.0.0.1:" + server.address().port + "/pdf/";
  let browser;
  try {
    browser = await engine.launch();
    console.log(engine.name());
    async function setup(options, live = false) {
      const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block", ...options });
      // Include popup tabs. Static requests must not carry document identifiers.
      const canaries=["PROOF_SECRET","AUTHOR_NOT_SHOWN","SUBJECT_NOT_SHOWN",
        "fixture@example.test","見本35","合成個票.pdf","名簿.csv","Sample Student"];
      context.on("request",req=>{
        if(!/^https?:/.test(req.url())) return;
        const details=JSON.stringify([req.url(),req.headers()]).toLowerCase();
        if(req.postDataBuffer()!==null || canaries.some(value=>
          [value,encodeURIComponent(value)].some(v=>details.includes(v.toLowerCase()))))
          errors.push("Unexpected request body or document identifier");
      });
      await context.route(/^https?:/, route => {
        const request = route.request();
        const url = request.url();
        if (request.method() === "GET") {
          if (url.startsWith(home)) {
            const name=url.slice(home.length).split("#")[0];
            if (runtime.has(name.endsWith("/") || !name ? name+"index.html" : name)) return route.continue();
          }
          if (live && url.startsWith("https://cdn.jsdelivr.net/npm/pdfjs-dist@" + versions["pdfjs-dist"] + "/")) {
            if (url.includes("/cmaps/")) console.log("CDN CMap requested");
            return route.continue();
          }
          const base = "https://cdn.jsdelivr.net/npm/pdfjs-dist@" + versions["pdfjs-dist"] + "/";
          const resource = url.slice(base.length);
          if (url.startsWith(base) && /^(cmaps|standard_fonts|wasm|iccs)\/[a-zA-Z0-9_.-]+$/.test(resource)) {
            return route.fulfill({path:path.join(root,"node_modules/pdfjs-dist",resource),
              contentType:"application/octet-stream",headers:{"Access-Control-Allow-Origin":"*"}});
          }
          if (cdn.has(url)) return route.fulfill({
            path: cdn.get(url), contentType: url.endsWith(".gz") ? "application/octet-stream" : "text/javascript",
            headers: { "Access-Control-Allow-Origin": "*" }
          });
        }
        errors.push(request.method() + " outside the static release list");
        return route.abort();
      });
      await context.routeWebSocket(/.*/, socket=>{ errors.push("WebSocket"); socket.close(); });
      await context.exposeFunction("recordViolation", directive => errors.push("CSP " + directive));
      await context.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", event => window.recordViolation(location.pathname + " " + event.effectiveDirective + " " + event.blockedURI.split("?")[0]));
      });
      const page = await context.newPage();
      page.on("pageerror", error => errors.push(error.message));
      page.on("response", response => {
        if (!response.ok()) errors.push(response.status() + " " + response.url());
      });
      return page;
    }
    if (process.env.CHECK_JAPANESE === "1") {
      // Synthetic ReportLab CID sample, HeiseiMin-W3, text 日本語の学習資料.
      const page = await setup({}, true);
      await page.goto(home + "image/");
      await page.locator("#file").setInputFiles({name:"sample.pdf",mimeType:"application/pdf",
        buffer:japaneseSample()});
      await page.locator("#convert:enabled").click({timeout:15000});
      const png = await download(page, page.locator("#download:enabled"), "sample_01.png");
      await require("node:fs/promises").writeFile(path.join(results,"japanese.png"), png);
      assert.deepEqual(errors, []);
      return;
    }
    for (const width of [375,768]) {
      const touch = await setup({hasTouch:true, viewport:{width,height:900}});
      let touches = 0;
      await touch.exposeFunction("countTap", () => { touches++; });
      await touch.addInitScript(() => document.addEventListener("touchstart", () => window.countTap()));
      await touch.goto(home);
      for (const tool of ["image","merge","word","pages","photos","docx","print","mark","scan","individual","compare","batch","worksheet","excel"]) {
        await touch.locator('a[href="./' + tool + '/"]').first().tap();
        await touch.waitForURL(home + tool + "/");
        assert.ok(await touch.evaluate(() => document.documentElement.scrollWidth <=
          document.documentElement.clientWidth), engine.name() + " " + tool + " " + width);
        await touch.locator(".nav-link").tap();
        await touch.waitForURL(home);
      }
      assert.ok(touches > 0, engine.name() + " touchstart " + width);
      await touch.context().close();
      assert.deepEqual(errors, []);
    }
    const page = await setup({});
    await page.goto(home);
    await layout(page, "home");
    assert.deepEqual(errors, []);
    for (const [tool, verify] of Object.entries({ image: checkImages, merge: checkMerge, word: checkWord, pages: checkPages, photos: checkPhotos, docx: checkDocx, print: checkPrint, mark: checkMark, scan: require("./scan.cjs"), individual: require("./individual.cjs"), compare: require("./compare.cjs"), batch: require("./batch.cjs"), worksheet: require("./worksheet.cjs"), excel: checkExcel })) {
      await page.locator('a[href="./' + tool + '/"]').first().click();
      await page.waitForURL(home + tool + "/");
      await layout(page, tool);
      assert.deepEqual(errors, []);
      await verify(page);
      if (tool==="mark") { await page.goto(home+"mark/"); await require("./score.cjs")(page); }
      if (tool==="mark") { await page.goto(home+"mark/"); await require("./stamps.cjs")(page); }
      if (tool==="word") { await page.goto(home+"word/"); await require("./word.cjs")(page); }
      if (tool==="individual") { await page.goto(home+"individual/"); await require("./match.cjs")(page); }
      if (tool==="mark") { await page.goto(home+"mark/"); await require("./preflight.cjs")(page); }
      if (tool==="mark") { await page.goto(home+"mark/"); await require("./pen.cjs")(page); }
      if (tool==="photos") { await page.goto(home+"photos/"); await require("./camera.cjs")(page); }
      if (tool==="individual") { await page.goto(home+"individual/"); await require("./cancel.cjs")(page); }
      if (tool==="mark") { await page.goto(home+"mark/"); await require("./proof.cjs")(page); }
      if (tool==="print") { await page.goto(home+"print/"); await require("./target.cjs")(page); }
      if (tool === "docx") { await checkOCR(page); await verticalScan(page); }
      if (tool==="docx") { await page.goto(home+"docx/"); await require("./layout.cjs")(page); }
      if (tool === "image") await checkPassword(page);
      if (tool === "merge") await checkOffline(page);
      await page.locator('header a[href="../"]').first().click();
      await page.waitForURL(home);
      assert.deepEqual(errors, []);
      console.log(tool + " passed");
    }
    await page.goto(home+"scan/");
    await require("./guide.cjs")(page);
    await require("./double.cjs")(page,home);
    assert.deepEqual(errors, []);
    if (engine===chromium) {
      let app=await setup({serviceWorkers:"allow"});
      await app.goto(home);
      await app.locator("#prepare").click();
      await app.getByText(/オフライン用の保存が完了しました/).waitFor({timeout:60000});
      const ctx=app.context();
      await ctx.unrouteAll({behavior:"wait"});
      await ctx.setOffline(true);
      const keys=()=>app.evaluate(async ()=>(await caches.keys()).sort().map(String));
      const cache=await keys();
      assert.equal(cache.length,1);
      const saved=()=>app.evaluate(async ()=>(await (await caches.open((await caches.keys())[0])).keys()).map(r=>r.url).sort());
      const before=await saved();
      assert.ok(before.length>50 && before.every(url=>!url.includes("?")));
      await app.close();
      app=await ctx.newPage();
      app.on("pageerror",()=>errors.push("offline error"));
      await app.goto(home);
      await app.reload();
      for (const tool of ["image","merge","word","pages","photos","print","mark","scan","individual","compare","batch","worksheet","excel","docx"]) {
        await app.goto(home+tool+"/");
        await app.locator("h1").waitFor();
        await app.locator("#choose:enabled").waitFor();
        if (tool==="word") await checkWord(app);
        if (tool==="scan") await require("./scan.cjs")(app);
        if (tool==="worksheet") await require("./worksheet.cjs")(app);
        if (tool==="batch") await require("./batch.cjs")(app);
        if (tool==="compare") await require("./compare.cjs")(app);
        if (tool==="photos") await require("./camera.cjs")(app);
        if (tool==="mark") await require("./preflight.cjs")(app);
        if (tool==="individual") {
          await require("./match.cjs")(app);
          await app.goto(home+"individual/");
        }
        if (tool==="individual") await require("./individual.cjs")(app,false);
      }
      await checkDocx(app);
      await checkOCR(app);
      assert.deepEqual(await saved(),before);
      // Check the body of every cached asset, not just its URL.
      assert.ok(await app.evaluate(async entries=>{
        const cache=await caches.open((await caches.keys())[0]);
        for (const [url,expected] of entries) {
          const response=await cache.match(url);
          if(!response) return false;
          const sum=new Uint8Array(await crypto.subtle.digest("SHA-256",await response.arrayBuffer()));
          if ("sha256-"+btoa(String.fromCharCode(...sum))!==expected) return false;
        }
        return true;
      },Array.from(release.release.files,([name,sum])=>[new URL(name,home).href,sum])));
      assert.equal(await app.evaluate(()=>localStorage.length+sessionStorage.length),0);
      assert.deepEqual(await app.evaluate(async()=>indexedDB.databases()),[]);
      assert.deepEqual(before,Array.from(release.release.files,([name])=>new URL(name,home).href).sort());
      assert.deepEqual(errors,[]);
      console.log("Offline Japanese PDF, OCR, DOCX and static-only cache passed");
      await ctx.close();
    }

  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}

smoke(chromium).then(() => process.env.CHECK_JAPANESE === "1" ? undefined : smoke(webkit)).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
