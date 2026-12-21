import { engine, zipEngine, CDN } from "../engines.mjs";
import { fitPage, parsePages, safeBase } from "../image/core.mjs";
import { build, lines } from "./core.mjs";

const $ = id => document.getElementById(id);
const say = msg => { $("status").textContent = msg; };
let file, busy = false;
function clearResult() {
  if ($("download").hasAttribute("href")) URL.revokeObjectURL($("download").href);
  $("download").removeAttribute("href");
  $("result").hidden = true;
}
function select(files) {
  if (busy) return;
  clearResult();
  $("work").hidden = true;
  file = null;
  if (files.length !== 1 || !files[0].size || files[0].size > 50 * 1024 ** 2)
    return say("50 MiB以内のPDFを1件選択してください。");
  file = files[0];
  $("range").value = "";
  $("work").hidden = false;
  say(file.name);
}

async function snapshot(page) {
  const base = page.getViewport({scale:1});
  const {scale,width,height} = fitPage(base.width, base.height, 150, 2400, 4000000);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    await page.render({canvasContext:canvas.getContext("2d"),viewport:page.getViewport({scale}),background:"white"}).promise;
    const blob = await new Promise(resolve => canvas.toBlob(resolve,"image/jpeg",.9));
    if (!blob || blob.type !== "image/jpeg") throw Error();
    return {width,height,jpeg:new Uint8Array(await blob.arrayBuffer())};
  } finally {
    canvas.width = canvas.height = 0;
  }
}

async function convert() {
  if (!file || busy) return;
  busy = true;
  $("choose").disabled = $("work").inert = true;
  clearResult();
  say("PDFを読み込んでいます…");
  let task, problem = "プログラムを読み込めません。通信を確認して再度お試しください。";
  try {
    const [lib, Zip] = await Promise.all([engine(),zipEngine()]);
    problem = "PDFを開けません。破損やパスワード保護を確認してください。";
    task = lib.getDocument({data:await file.arrayBuffer(), cMapUrl:CDN+"cmaps/", cMapPacked:true,
      standardFontDataUrl:CDN+"standard_fonts/", wasmUrl:CDN+"wasm/", iccUrl:CDN+"iccs/",
      isEvalSupported:false, disableWorkerRendering:true});
    const pdf = await task.promise;
    const range = $("range").value.trim() || "1-" + pdf.numPages;
    let numbers;
    try { numbers = parsePages(range, pdf.numPages, 100); }
    catch (e) { say("全" + pdf.numPages + "ページ。" + e.message); return; }
    const visual = $("visual").checked;
    const pages = [], images = [];
    let bytes = 0, chars = 0, count = 0;
    for (const n of numbers) {
      problem = n + "ページ目の変換に失敗しました。ページ指定を変更してお試しください。";
      say("変換中 " + (pages.length + 1) + " / " + numbers.length);
      const page = await pdf.getPage(n);
      try {
        const text = visual ? [] : lines((await page.getTextContent()).items);
        if (text.length) {
          count += text.length;
          chars += text.reduce((sum,line) => sum + line.length,0);
          pages.push({lines:text});
        } else {
          const image = await snapshot(page);
          bytes += image.jpeg.length;
          images.push(n);
          pages.push(image);
        }
        if (bytes > 80 * 1024 ** 2 || chars > 2000000 || count > 100000)
          return say("出力が大きすぎます。ページ数を減らしてください。");
      } finally { page.cleanup(); }
    }
    problem = "Word文書を作成できません。ページ数を減らしてください。";
    const blob = await build(new Zip(),pages).generateAsync({type:"blob",
      mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
    $("download").download = safeBase(file.name) + ".docx";
    $("download").href = URL.createObjectURL(blob);
    $("summary").textContent = "変換元 " + pages.length + "ページのうち、文字 " + (pages.length-images.length) +
      "ページ、画像 " + images.length + "ページ。" + (images.length ? "画像の文字は編集できません。" : "") +
      (images.length && !visual ? " 文字が取れなかった元ページ番号 " + images.join("、") : "");
    $("result").hidden = false;
    say("変換が完了しました。");
    $("download").focus();
    $("result").scrollIntoView({block:"nearest"});
  } catch {
    say(problem);
  } finally {
    if (task) await task.destroy().catch(()=>{});
    busy = false;
    $("choose").disabled = $("work").inert = false;
  }
}
$("choose").disabled = false;
$("choose").onclick = () => $("file").click();
$("file").onchange = e => { select(e.target.files); e.target.value = ""; };
$("work").oninput = () => { clearResult(); say(file.name); };
$("convert").onclick = convert;
window.ondragover = e => e.preventDefault();
window.ondrop = e => { e.preventDefault(); select(e.dataTransfer.files); };
ToolboxTransfer.receive("docx",select);
