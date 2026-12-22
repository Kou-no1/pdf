import {createJob} from "./job.mjs";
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

export async function render(page, dpi, canvas=document.createElement("canvas"), limit=6000000, signal) {
  signal?.throwIfAborted();
  const base = page.getViewport({scale:1});
  const {width,height,scale} = fitPage(base.width,base.height,dpi,3600,limit);
  const viewport = page.getViewport({scale});
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d",{alpha:false,willReadFrequently:true});
  const drawing=page.render({canvasContext:ctx,viewport,background:"white"});
  const stop=()=>drawing.cancel();
  signal?.addEventListener("abort",stop,{once:true});
  try { await drawing.promise; }
  catch(e) { canvas.width=canvas.height=0; throw e; }
  finally { signal?.removeEventListener("abort",stop); }
  return {canvas,viewport,base,ctx};
}

export async function encode(canvas, type="image/jpeg", quality=.94) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve,type,quality));
  check(blob?.type === type, "画像に変換できません。ページ数を減らしてお試しください。");
  return new Uint8Array(await blob.arrayBuffer());
}

export async function openPdf(file,{bytes=50*1024**2,pages=50}={},signal) {
  check(file && file.size>0 && file.size<=bytes,"PDFの容量を確認してください（上限"+bytes/1024**2+" MiB）。");
  signal?.throwIfAborted();
  const lib=await engine();
  const data=await file.arrayBuffer();
  signal?.throwIfAborted();
  const task=lib.getDocument({data,cMapUrl:CDN+"cmaps/",cMapPacked:true,
    standardFontDataUrl:CDN+"standard_fonts/",wasmUrl:CDN+"wasm/",iccUrl:CDN+"iccs/",
    isEvalSupported:false,disableWorkerRendering:true,
    isOffscreenCanvasSupported:false,isImageDecoderSupported:false});
  const stop=()=>task.destroy().catch(()=>{});
  signal?.addEventListener("abort",stop,{once:true});
  try {
    const pdf=await task.promise;
    pdf.destroy=()=>task.destroy();
    signal?.throwIfAborted();
    check(pdf.numPages<=pages,pages+"ページを超えています。先に分割してください。");
    return pdf;
  } catch(e) {
    await stop();
    throw e;
  } finally { signal?.removeEventListener("abort",stop); }
}

export function setup(tool, initialize, {onClear,sizeLabel=formatSize}={}) {
  const jobs=createJob();
  let file, pdf, controller, output;
  function clear() {
    window.ToolboxTransfer.invalidate();
    onClear?.();
    release();
  }
  function release() {
    if (output) URL.revokeObjectURL($("download").href);
    output = null;
    $("download").removeAttribute("href");
    $("result").hidden = true;
  }
  function finish(data, suffix, summary, anonymous=false) {
    check(data.length <= 150*1024**2,"出力が150 MiBを超えました。ページを分割してください。");
    release();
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
  async function run(fn, cancellable=true, invalidate=true) {
    if (controller) return;
    const job=jobs.begin();
    const {signal}=job;
    controller={abort:jobs.invalidate};
    if (invalidate) clear();
    $("choose").disabled = $("work").inert = true;
    $("cancel").hidden = !cancellable;
    $("work").classList.add("busy");
    try {
      await fn({file,pdf,signal,finish:(...args)=>{
        jobs.assertCurrent(job);
        finish(...args);
      }});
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
    return run(async ({signal}) => {
      $("work").hidden=true;
      await pdf?.destroy().catch(()=>{});
      pdf=file=null;
      check(files.length===1,"PDFを1件選択してください。");
      file=files[0];
      say("PDFを開いています…");
      check(tool==="excel" || window.PDFLib,"PDF作成の準備に失敗しました。通信を確認して再読み込みしてください。");
      pdf=await openPdf(file,{pages:tool==="excel"?200:50},signal);
      await initialize(pdf,file);
      signal.throwIfAborted();
      $("work").hidden = false;
      say(file.name+" ・ "+pdf.numPages+"ページ ・ "+sizeLabel(file.size));
    });
  }
  $("choose").disabled = false;
  $("choose").onclick = () => $("file").click();
  $("file").onchange = e => { load(Array.from(e.target.files)); e.target.value=""; };
  window.addEventListener("pagehide",()=>{
    jobs.dispose();
    clear();
    pdf?.destroy().catch(()=>{});
    file=pdf=null;
  });
  $("work").addEventListener("input",event=>{
    if (event.target.closest("[data-view]")) return;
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
