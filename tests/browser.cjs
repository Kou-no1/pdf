"use strict";
const assert = require("node:assert/strict");
const { mkdir, readFile } = require("node:fs/promises");
const { createServer } = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright");
const { PDFDocument, degrees } = require("pdf-lib");
const JSZip = require("jszip");
const versions = require("../package.json").devDependencies;

const root = path.resolve(__dirname, "..");
const results = path.join(root, "test-results");
const types = {
  ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml",
  ".mjs": "text/javascript", ".js": "text/javascript"
};

// Use the same subdirectory as Pages. Only serve the application's static assets.
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (!/^\/pdf\/(?:image\/|merge\/|word\/|assets\/)?[a-zA-Z0-9_.-]*$/.test(url.pathname)) {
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
    if (capture && (width === 1280 || (capture === "home" && width === 375))) {
      await page.screenshot({
        path: path.join(results, capture + "-" + width + ".png"),
        fullPage: true, animations: "disabled"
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
  assert.equal(await page.locator("#grid .card").count(), 2);
  assert.match(await page.locator(".carddetails .fine").first().textContent(), /600 × 300 px/);
  await layout(page);

  const png = await download(page, page.locator(".cardbuttons button").first(), "sample_01.png");
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.readUInt32BE(16), 600);
  assert.equal(png.readUInt32BE(20), 300);
  await page.locator(".thumb").first().click();
  await page.locator("#preview").waitFor();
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
  await page.locator("#sort").click();
  assert.deepEqual(await page.locator(".file-name").allTextContents(), ["2_本文.pdf", "10_添付.pdf"]);
  await layout(page);
  await page.locator("#output-name").fill("学年/資料.PDF");
  await page.locator("#merge").click();
  await page.locator("#result").waitFor();
  const merged = await PDFDocument.load(await download(page, page.locator("#download"), "学年_資料.pdf"));
  assert.deepEqual(merged.getPages().map(p => [p.getWidth(), p.getHeight(), p.getRotation().angle]), [
    [200, 100, 0], [100, 200, 0], [420, 297, 90]
  ]);

  await files.setInputFiles({ name: "bad.pdf", mimeType: "application/pdf", buffer: Buffer.from("invalid") });
  await page.locator(".file-row.error").waitFor();
  assert.ok(await page.locator("#result").isHidden());
  assert.ok(await page.locator("#merge").isDisabled());
  await page.getByRole("button", { name: "削除 bad.pdf" }).click();
  await page.locator("#merge:enabled").waitFor();
}

async function checkWord(page) {
  const link = page.locator('a[href="https://docx2pdf-c04c.onrender.com/"]');
  assert.ok(await link.isVisible());
  assert.equal(await link.getAttribute("target"), "_blank");
  const rel = (await link.getAttribute("rel")).split(/\s+/);
  assert.ok(rel.includes("noopener") && rel.includes("noreferrer"));
  assert.equal(await page.locator('input[type="file"]').count(), 0);
  // Never follow the link or send documents to the converter from tests.
}

async function smoke() {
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
    browser = await chromium.launch();
    const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
    await context.route("**/*", route => {
      const request = route.request();
      const url = request.url();
      if (request.method() === "GET") {
        if (url.startsWith(home)) return route.continue();
        if (cdn.has(url)) return route.fulfill({
          path: cdn.get(url), contentType: "text/javascript",
          headers: { "Access-Control-Allow-Origin": "*" }
        });
      }
      errors.push(request.method() + " " + url);
      return route.abort();
    });
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", response => {
      if (!response.ok()) errors.push(response.status() + " " + response.url());
    });
    await page.goto(home);
    await layout(page, "home");
    for (const [tool, verify] of Object.entries({ image: checkImages, merge: checkMerge, word: checkWord })) {
      await page.locator('a[href="./' + tool + '/"]').first().click();
      await page.waitForURL(home + tool + "/");
      await layout(page, tool);
      await verify(page);
      await page.locator('header a[href="../"]').first().click();
      await page.waitForURL(home);
      assert.deepEqual(errors, []);
      console.log(tool + " passed");
    }
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}

smoke().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
