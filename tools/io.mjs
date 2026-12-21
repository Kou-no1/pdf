import {engine,CDN} from "../engines.mjs";
import {fitPage,safeBase} from "../image/core.mjs";

export const $ = id => document.getElementById(id);
export const choice = name => document.querySelector('input[name="'+name+'"]:checked').value;
export const say = text => { $("status").textContent = text; };
export const formatSize = n => n < 1048576 ? Math.ceil(n/1024)+" KB" : (n/1048576).toFixed(2)+" MB";
export function check(ok, message) {
  if (!ok) throw new UserError(message);
}
class UserError extends Error {}

export async function render(page, dpi, canvas=document.createElement("canvas"), limit=6000000) {
  const base = page.getViewport({scale:1});
  const {width,height,scale} = fitPage(base.width,base.height,dpi,3600,limit);
  const viewport = page.getViewport({scale});
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d",{alpha:false,willReadFrequently:true});
  await page.render({canvasContext:ctx,viewport,background:"white"}).promise;
  return {canvas,viewport,base,ctx};
}

export async function encode(canvas, type="image/jpeg", quality=.94) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve,type,quality));
  check(blob?.type === type, "画像に変換できません。ページ数を減らしてお試しください。");
  return new Uint8Array(await blob.arrayBuffer());
}

export function setup(tool, initialize) {
  let task, file, pdf, controller, output;
  function clear() {
    if (output) URL.revokeObjectURL($("download").href);
    output = null;
    $("download").removeAttribute("href");
    $("result").hidden = true;
  }
  function finish(data, suffix, summary, anonymous=false) {
    check(data.length <= 150*1024**2,"出力が150 MiBを超えました。ページを分割してください。");
    clear();
    const type = tool==="excel" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf";
    output = new File([data],(anonymous ? "" : safeBase(file.name)+"_")+suffix,{type});
    $("download").download = output.name;
    $("download").href = URL.createObjectURL(output);
    $("summary").textContent = summary;
    $("result").hidden = false;
    say("作成が完了しました。");
    $("download").focus();
    $("result").scrollIntoView({block:"nearest"});
  }
  async function run(fn, cancellable=true) {
    if (controller) return;
    controller = new AbortController();
    const {signal} = controller;
    clear();
    $("choose").disabled = $("work").inert = true;
    $("cancel").hidden = !cancellable;
    $("work").classList.add("busy");
    try {
      await fn({file,pdf,signal,finish});
    } catch(e) {
      clear();
      say(signal.aborted ? "処理を中止しました。" : e instanceof UserError ? e.message :
        "処理できませんでした。ファイルの破損・パスワード保護・通信環境を確認してください。");
      $("status").focus();
    } finally {
      controller.abort();
      controller = null;
      $("choose").disabled = $("work").inert = false;
      $("work").classList.remove("busy");
      $("cancel").hidden = true;
    }
  }
  function load(files) {
    return run(async () => {
      $("work").hidden = true;
      if (task) await task.destroy().catch(()=>{});
      pdf = task = file = null;
      check(files.length===1 && files[0].size && files[0].size<=50*1024**2,"50 MiB以内のPDFを1件選択してください。");
      file = files[0];
      say("PDFを開いています…");
      const lib = await engine();
      check(tool==="excel" || window.PDFLib,"PDF作成の準備に失敗しました。通信を確認して再読み込みしてください。");
      task = lib.getDocument({data:await file.arrayBuffer(),cMapUrl:CDN+"cmaps/",cMapPacked:true,
        standardFontDataUrl:CDN+"standard_fonts/",wasmUrl:CDN+"wasm/",iccUrl:CDN+"iccs/",
        isEvalSupported:false,disableWorkerRendering:true});
      pdf = await task.promise;
      const limit = tool==="excel" ? 200 : 50;
      check(pdf.numPages<=limit,limit+"ページを超えています。先に分割してください。");
      await initialize(pdf);
      $("work").hidden = false;
      say(file.name+" ・ "+pdf.numPages+"ページ ・ "+formatSize(file.size));
    }, false);
  }
  $("choose").disabled = false;
  $("choose").onclick = () => $("file").click();
  $("file").onchange = e => { load(Array.from(e.target.files)); e.target.value=""; };
  $("work").addEventListener("input",()=>{
    if (output) say("設定が変わりました。再作成してください。");
    clear();
  });
  $("cancel").onclick = () => controller?.abort();
  window.ondragover = e => e.preventDefault();
  window.ondrop = e => { e.preventDefault(); load(Array.from(e.dataTransfer.files)); };
  ToolboxTransfer.receive(tool,load);
  if (tool!=="excel") ToolboxTransfer.buttons(tool,()=>output && [output]);
  return {run,clear};
}
