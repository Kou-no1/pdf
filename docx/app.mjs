import {parseTsv} from "../tools/layout.mjs";
import {correctionPanel} from "./correction.mjs";
import { engine, zipEngine, CDN } from "../engines.mjs";
import { fitPage, parsePages, safeBase } from "../image/core.mjs";
import {straighten} from "./deskew.mjs";
import { build, lines } from "./core.mjs";

const $ = id => document.getElementById(id);
const say = msg => { $("status").textContent = msg; };
let file, busy = false, controller;
let drafts = [];

function clearReview() {
  for (const item of drafts) URL.revokeObjectURL(item.url);
  drafts = [];
  $("drafts").replaceChildren();
  $("review").hidden = true;
}

let textURL;
function discardText() {
  if (textURL) URL.revokeObjectURL(textURL);
  textURL=null;
}
$("saveText").onclick=()=>{
  if (busy || !drafts.length) return;
  discardText();
  const content=drafts.map(item=>item.field.value).join("\n\f\n");
  if (content.length>2000000) return say("文字が多すぎます。内容を短くしてください。");
  textURL=URL.createObjectURL(new Blob(["\uFEFF",content],{type:"text/plain;charset=utf-8"}));
  const link=document.createElement("a");
  link.href=textURL;
  link.download="校正結果.txt";
  link.click();
};
function clearResult() {
  discardText();
  if ($("download").hasAttribute("href")) URL.revokeObjectURL($("download").href);
  $("download").removeAttribute("href");
  $("result").hidden = true;
}
function select(files) {
  if (busy) return;
  clearResult();
  clearReview();
  $("readStates").textContent="";
  $("work").hidden = true;
  file = null;
  if (files.length !== 1 || !files[0].size || files[0].size > 50 * 1024 ** 2)
    return say("50 MiB以内のPDFを1件選択してください。");
  file = files[0];
  $("range").value = "";
  $("work").hidden = false;
  say(file.name);
}

async function snapshot(page, ocr) {
  const base = page.getViewport({scale:1});
  const {scale,width,height} = fitPage(base.width, base.height, ocr ? 240 : 150, ocr ? 3000 : 2400, ocr ? 6000000 : 4000000);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    await page.render({canvasContext:canvas.getContext("2d"),viewport:page.getViewport({scale}),background:"white"}).promise;
    const angle = ocr && $("deskew").checked ? straighten(canvas,$("vertical").checked) : 0;
    const blob = await new Promise(resolve => canvas.toBlob(resolve,"image/jpeg",.9));
    if (!blob || blob.type !== "image/jpeg") throw Error();
    return {width:canvas.width,height:canvas.height,angle,jpeg:new Uint8Array(await blob.arrayBuffer())};
  } finally {
    canvas.width = canvas.height = 0;
  }
}

async function convert() {
  if (!file || busy) return;
  busy = true;
  $("choose").disabled = $("work").inert = true;
  clearResult();
  clearReview();
  $("readStates").textContent="";
  const ocr = $("ocr").checked;
  controller = new AbortController();
  const {signal} = controller;
  $("cancel").hidden = !ocr;
  say("PDFを読み込んでいます…");
  const progress=new Map();
  let current;
  function record(label) {
    if (current!=null) progress.set(current,label);
    $("readStates").textContent=Array.from(progress,([n,state])=>n+"頁 "+state).join(" ／ ");
  }
  let task, problem = "プログラムを読み込めません。通信を確認して再度お試しください。";
  try {
    const [lib, Zip] = await Promise.all([engine(),zipEngine()]);
    problem = "PDFを開けません。破損やパスワード保護を確認してください。";
    task = lib.getDocument({data:await file.arrayBuffer(), cMapUrl:CDN+"cmaps/", cMapPacked:true,
      standardFontDataUrl:CDN+"standard_fonts/", wasmUrl:CDN+"wasm/", iccUrl:CDN+"iccs/",
      isEvalSupported:false, disableWorkerRendering:true});
    const pdf = await task.promise;
    signal.throwIfAborted();
    const range = $("range").value.trim() || "1-" + pdf.numPages;
    let numbers;
    try { numbers = parsePages(range, pdf.numPages, ocr ? 10 : 100); }
    catch (e) { say("全" + pdf.numPages + "ページ。" + e.message); return; }
    for (const n of numbers) progress.set(n,"未検査");
    record();
    let recognize;
    if (ocr) {
      problem = "OCRを準備できません。通信環境を確認し、新しいブラウザーで再度お試しください。";
      say("日本語の認識プログラムと辞書を準備しています…");
      const {startOCR} = await import("./ocr.mjs");
      recognize = await startOCR(signal,$("vertical").checked);
    }
    const visual = $("visual").checked;
    const pages = [], images = [];
    let bytes = 0, chars = 0, count = 0;
    for (const n of numbers) {
      current=n;
      problem = n + "ページ目の変換に失敗しました。ページ指定を変更してお試しください。";
      signal.throwIfAborted();
      say((ocr ? "文字を読み取り中 " : "変換中 ") + ((ocr ? drafts.length : pages.length) + 1) + " / " + numbers.length);
      const page = await pdf.getPage(n);
      try {
        if (ocr) {
          const image = await snapshot(page,true);
          bytes += image.jpeg.length;
          if (bytes > 80 * 1024 ** 2) throw Error();
          const tsv=await recognize(image.jpeg,"layout");
          signal.throwIfAborted();
          const spans=parseTsv(tsv,{width:image.width,height:image.height,page:n});
          const item=correctionPanel(n,image,spans);
          drafts.push(item);
          $("drafts").append(item.article);
          record("画像OCR済み");
          current=null;
          continue;
        }
        const text = visual ? [] : lines((await page.getTextContent()).items);
        record(visual?"未検査（画像保存）":"文字層のみ");
        current=null;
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
    if (ocr) {
      $("review").hidden = false;
      say("読み取りが終わりました。内容を確認してWordを作成してください。");
      $("reviewTitle").focus();
    } else {
      await saveWord(Zip,pages,images,visual);
    }
  } catch {
    clearReview();
    record(signal.aborted?"未検査（中止）":"読取失敗");
    say(signal.aborted ? "読み取りを中止しました。" : problem);
  } finally {
    controller.abort();
    $("cancel").hidden = true;
    if (task) await task.destroy().catch(()=>{});
    busy = false;
    $("choose").disabled = $("work").inert = false;
  }
}
async function saveWord(Zip,pages,images,visual) {
  const blob = await build(new Zip(),pages).generateAsync({type:"blob",
    mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
  if (!file) return;
  $("download").download = safeBase(file.name) + ".docx";
  $("download").href = URL.createObjectURL(blob);
  $("summary").textContent = "変換元 " + pages.length + "ページのうち、文字 " + (pages.length-images.length) +
    "ページ、画像 " + images.length + "ページ。" + (images.length ? "画像の文字は編集できません。" : "") +
    (images.length && !visual ? " 画像で保存した元ページ番号 " + images.join("、") : "");
  $("result").hidden = false;
  say("変換が完了しました。");
  $("download").focus();
  $("result").scrollIntoView({block:"nearest"});
}

$("cancel").onclick = () => {
  controller.abort();
  say("中止しています…");
};
$("drafts").oninput = () => { clearResult(); say("修正内容を反映するには、Wordを再作成してください。"); };
$("create").onclick = async () => {
  if (busy || !drafts.length) return;
  busy = true;
  $("choose").disabled = $("work").inert = $("review").inert = true;
  clearResult();
  try {
    const images = [];
    let chars = 0, count = 0;
    const pages = drafts.map(({number,image,field}) => {
      const text = field.value.trim();
      if (!text) {
        images.push(number);
        return image;
      }
      chars += text.length;
      const lines = text.split("\n");
      count += lines.length;
      return {lines};
    });
    if (chars > 2000000 || count > 100000) return say("文字が多すぎます。内容を短くしてください。");
    await saveWord(await zipEngine(),pages,images,false);
  } catch {
    say("Word文書を作成できません。内容を確認してください。");
  } finally {
    busy = false;
    $("choose").disabled = $("work").inert = $("review").inert = false;
  }
};
$("choose").disabled = false;
$("choose").onclick = () => $("file").click();
$("file").onchange = e => { select(e.target.files); e.target.value = ""; };
$("work").oninput = () => {
  clearReview();
  $("readStates").textContent="";
  clearResult();
  $("ocrOptions").hidden = !$("ocr").checked;
  $("convert").textContent = $("ocr").checked ? "文字を読み取る" : "Wordに変換";
  say(file.name);
};
$("convert").onclick = convert;
window.ondragover = e => e.preventDefault();
window.ondrop = e => { e.preventDefault(); select(e.dataTransfer.files); };
ToolboxTransfer.receive("docx",select);

window.addEventListener("pagehide",()=>{
  controller?.abort();
  file=null;
  clearResult();
  clearReview();
});
