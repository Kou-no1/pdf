import {parsePages,fitPage,cropBounds,safeBase,outputName} from "./core.mjs";

const CDN="https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/";
let enginePromise,zipPromise;
function engine(){
  if(!enginePromise)enginePromise=import(CDN+"legacy/build/pdf.min.mjs").then(lib=>{
    lib.GlobalWorkerOptions.workerSrc=CDN+"legacy/build/pdf.worker.min.mjs";return lib;
  }).catch(e=>{enginePromise=null;throw e});
  return enginePromise;
}
function zipEngine(){
  if(window.JSZip)return Promise.resolve(window.JSZip);
  if(!zipPromise)zipPromise=new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.crossOrigin="anonymous";
    script.integrity="sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG";
    script.src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
    script.onload=()=>window.JSZip?resolve(window.JSZip):reject(Error("ZIP library unavailable"));
    script.onerror=()=>{script.remove();reject(Error("ZIP library unavailable"))};
    document.head.append(script);
  }).catch(e=>{zipPromise=null;throw e});
  return zipPromise;
}
const $=id=>document.getElementById(id);
const read=name=>document.querySelector('input[name="'+name+'"]:checked').value;
const S={pdf:null,loading:null,file:null,base:"",pages:[],phase:"idle",cancelled:false,render:null,preview:null,previewUrl:null};
const MAX_INPUT=150*1024*1024,MAX_OUTPUT=180*1024*1024,MAX_PAGES=500;
const bytes=n=>n<1024?n+" B":n<1024*1024?(n/1024).toFixed(1)+" KB":(n/(1024*1024)).toFixed(1)+" MB";
const status=(message,error=false)=>{$("status").textContent=message;$("status").classList.toggle("error",error)};
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
function sync(){
  const active=S.phase!=="idle";
  $("choose").disabled=active;$("clear").disabled=active;
  $("settings").disabled=active||!S.pdf;$("convert").disabled=active||!S.pdf;
  $("cancel").hidden=!["load","convert"].includes(S.phase);
  $("cancel").disabled=S.cancelled;
  $("padBox").hidden=read("trim")!=="1";$("rangeBox").hidden=read("scope")!=="range";
  updateResults();
}
function updateResults(){
  const chosen=S.pages.filter(p=>p.selected);
  $("results").hidden=!S.pages.length;
  $("count").textContent=S.pages.length+"枚中 "+chosen.length+"枚を選択";
  $("size").textContent="選択した画像の合計 "+bytes(chosen.reduce((a,p)=>a+p.blob.size,0));
  $("all").textContent=chosen.length===S.pages.length?"すべて解除":"すべて選択";
  $("all").disabled=S.phase==="zip";
  $("download").disabled=!chosen.length||S.phase!=="idle";
  $("download").textContent=S.phase==="zip"?"ZIPを作成中…":chosen.length===1?"画像を保存":"ZIPで保存";
}
function releaseCanvas(c){if(c){c.width=0;c.height=0}}
function resetResults(){
  closePreview();
  for(const p of S.pages)URL.revokeObjectURL(p.thumb);
  S.pages=[];$("grid").replaceChildren();$("resultSettings").textContent="";
  updateResults();
}
async function disposePdf(){
  const task=S.loading;
  S.pdf=null;S.loading=null;
  if(task)try{await task.destroy()}catch{}
}
function progress(value,max,visible=true){
  const p=$("progress");p.max=Math.max(1,max);p.value=value;p.hidden=!visible;
}
async function clear(){
  if(S.phase!=="idle")return;
  S.phase="clear";sync();resetResults();
  await disposePdf();S.file=null;S.base="";$("fileInfo").hidden=true;$("choose").textContent="PDFファイルを選択";$("range").value="";
  progress(0,1,false);status("PDFを選択してください。");S.phase="idle";sync();
}
async function openFile(file){
  if(S.phase!=="idle"||!file)return;
  if(!/\.pdf$/i.test(file.name)&&file.type!=="application/pdf"){status("PDFファイルを選択してください。",true);return}
  if(!file.size||file.size>MAX_INPUT){status("空のPDF、または150 MBを超えるPDFは読み込めません。分割してお試しください。",true);return}
  S.phase="load";S.cancelled=false;sync();status("PDFを読み込んでいます…");progress(0,1);
  resetResults();await disposePdf();S.file=null;$("fileInfo").hidden=true;$("choose").textContent="PDFファイルを選択";
  try{
    const lib=await engine();
    if(S.cancelled)return;
    const data=new Uint8Array(await file.arrayBuffer());
    if(S.cancelled)return;
    const task=lib.getDocument({data,cMapUrl:CDN+"cmaps/",cMapPacked:true,standardFontDataUrl:CDN+"standard_fonts/",iccUrl:CDN+"iccs/",wasmUrl:CDN+"wasm/",isEvalSupported:false,disableWorkerRendering:true});
    S.loading=task;
    const dialog=$("unlock"), input=$("password"), form=$("unlockForm");
    task.onPassword=(submit,reason)=>{
      if(S.cancelled||task!==S.loading)return;
      $("unlockHint").textContent=reason===lib.PasswordResponses.INCORRECT_PASSWORD
        ?"パスワードが違います。もう一度入力してください。":"このPDFのパスワードを入力してください。";
      const finish=()=>{
        input.value="";
        form.onsubmit=dialog.oncancel=$("dismiss").onclick=null;
        dialog.close();
      };
      dialog.oncancel=$("dismiss").onclick=event=>{
        event.preventDefault();
        finish();
        $("cancel").click();
      };
      form.onsubmit=event=>{
        event.preventDefault();
        const value=input.value;
        finish();
        submit(value);
      };
      input.value="";
      dialog.showModal();
      input.focus();
    };
    S.pdf=await task.promise;
    if(S.cancelled){await disposePdf();return}
    S.file=file;S.base=safeBase(file.name);
    $("fileName").textContent=file.name;$("fileMeta").textContent=S.pdf.numPages+"ページ · "+bytes(file.size);$("fileInfo").hidden=false;$("choose").textContent="別のPDFを選択";
    $("range").value="";document.querySelector('input[name="scope"][value="all"]').checked=true;
    status("変換設定を選んで「画像に変換」を押してください。");
  }catch(e){
    await disposePdf();
    if(!S.cancelled)status("PDFを読み込めません。破損・パスワード・通信状態をご確認ください。",true);
  }finally{
    $("password").value="";
    $("unlockForm").onsubmit=$("unlock").oncancel=$("dismiss").onclick=null;
    if($("unlock").open)$("unlock").close();
    if(S.cancelled){await disposePdf();status("読み込みを中止しました。")}
    progress(0,1,false);S.phase="idle";S.cancelled=false;sync();
  }
}
function canvas(w,h){const c=document.createElement("canvas");c.width=w;c.height=h;return c}
function blobOf(c,format,quality){
  const type=format==="jpeg"?"image/jpeg":"image/png";
  return new Promise((resolve,reject)=>c.toBlob(b=>b&&b.type===type?resolve(b):reject(Error("画像の生成に失敗しました。")),type,quality));
}
async function renderPage(pageNumber,opt){
  let pg,c,out,thumb;
  try{
    pg=await S.pdf.getPage(pageNumber);
    if(S.cancelled)return null;
    const original=pg.getViewport({scale:1});
    const fit=fitPage(original.width,original.height,opt.dpi);
    const viewport=pg.getViewport({scale:fit.scale});
    c=canvas(fit.width,fit.height);
    const ctx=c.getContext("2d",{alpha:false,willReadFrequently:opt.trim});
    if(!ctx)throw Error("Canvasが利用できません。");
    ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);
    S.render=pg.render({canvas:c,viewport,background:"#ffffff"});
    await S.render.promise;S.render=null;
    if(S.cancelled)return null;
    out=c;
    if(opt.trim){
      const rect=cropBounds(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height,opt.pad*fit.scale);
      if(rect.w!==c.width||rect.h!==c.height){
        out=canvas(rect.w,rect.h);out.getContext("2d",{alpha:false}).drawImage(c,rect.x,rect.y,rect.w,rect.h,0,0,rect.w,rect.h);
        releaseCanvas(c);c=null;
      }
    }
    const image=await blobOf(out,opt.format,.92);
    if(S.cancelled)return null;
    const ratio=Math.min(1,360/Math.max(out.width,out.height));
    thumb=canvas(Math.max(1,Math.round(out.width*ratio)),Math.max(1,Math.round(out.height*ratio)));
    thumb.getContext("2d",{alpha:false}).drawImage(out,0,0,thumb.width,thumb.height);
    const thumbnail=await blobOf(thumb,"jpeg",.82);
    if(S.cancelled)return null;
    return {number:pageNumber,blob:image,thumb:URL.createObjectURL(thumbnail),w:out.width,h:out.height,dpi:fit.dpi,limited:fit.limited,selected:true,name:outputName(S.base,pageNumber,S.pdf.numPages,opt.format)};
  }finally{
    S.render=null;releaseCanvas(thumb);if(out!==c)releaseCanvas(out);releaseCanvas(c);
    try{pg?.cleanup()}catch{}
  }
}
async function convert(){
  if(S.phase!=="idle"||!S.pdf)return;
  let selected;
  try{
    const total=S.pdf.numPages;
    if(read("scope")==="all"&&total>MAX_PAGES)throw Error("1回の変換は500ページまでです。ページを指定してください。");
    selected=read("scope")==="all"?Array.from({length:total},(_,i)=>i+1):parsePages($("range").value,total);
    if(selected.length>MAX_PAGES)throw Error("1回の変換は500ページまでです。ページを指定してください。");
  }catch(e){status(e.message,true);return}
  const opt={dpi:Number(read("dpi")),format:read("format"),trim:read("trim")==="1",pad:Number(read("pad"))};
  S.phase="convert";S.cancelled=false;resetResults();sync();progress(0,selected.length);
  $("resultSettings").textContent=opt.format.toUpperCase()+" · "+opt.dpi+" dpi指定 · "+(opt.trim?"余白カット":"用紙全体")+"（設定変更後は再変換が必要）";
  let sum=0,failed=[],limited=0,capped=false,done=0;
  try{
    for(const n of selected){
      if(S.cancelled)break;
      status("変換中 "+(done+1)+" / "+selected.length+"（"+n+"ページ目）");
      await pause();
      try{
        if(S.cancelled)break;
        const p=await renderPage(n,opt);
        if(!p||S.cancelled){if(p)URL.revokeObjectURL(p.thumb);break}
        if(sum+p.blob.size>MAX_OUTPUT){URL.revokeObjectURL(p.thumb);capped=true;break}
        sum+=p.blob.size;if(p.limited)limited++;
        S.pages.push(p);addCard(p);
      }catch(e){if(S.cancelled)break;failed.push(n)}
      done++;progress(done,selected.length);updateResults();
      await pause();
    }
  }finally{
    const parts=[S.cancelled?"変換を中止しました。":capped?"画像容量の上限に達しました。":"変換が終了しました。",S.pages.length+" / "+selected.length+"枚を保存できます。"];
    if(failed.length)parts.push("失敗: "+failed.slice(0,15).join(", ")+(failed.length>15?" ほか":"")+"ページ。");
    if(limited)parts.push(limited+"枚は解像度を自動調整しました。");
    if(capped)parts.push("残りは範囲を分けて変換してください。");
    status(parts.join(" "),Boolean(failed.length||capped||!S.pages.length&&!S.cancelled));
    S.phase="idle";S.cancelled=false;sync();
    if(S.pages.length){
      $("resultTitle").focus({preventScroll:true});
      $("resultTitle").scrollIntoView({block:"start"});
    }
  }
}
function addCard(p){
  const card=document.createElement("article");card.className="card selected";
  const zoom=document.createElement("button");zoom.type="button";zoom.className="thumb";zoom.setAttribute("aria-label",p.number+"ページを拡大");
  const img=document.createElement("img");img.src=p.thumb;img.alt=p.number+"ページのプレビュー";img.loading="lazy";img.decoding="async";zoom.append(img);zoom.onclick=()=>showPreview(p);
  const details=document.createElement("div");details.className="carddetails";
  const label=document.createElement("label");label.className="check";
  const box=document.createElement("input");box.type="checkbox";box.checked=true;label.append(box,document.createTextNode(p.number+"ページ"));
  box.onchange=()=>{p.selected=box.checked;card.classList.toggle("selected",p.selected);updateResults()};p.box=box;p.card=card;
  const meta=document.createElement("p");meta.className="fine"+(p.limited?" notice-error":"");meta.textContent=p.w+" × "+p.h+" px · "+bytes(p.blob.size)+(p.limited?" · 約"+p.dpi+" dpi":"");
  const actions=document.createElement("div");actions.className="cardbuttons";
  const saveBtn=document.createElement("button");saveBtn.type="button";saveBtn.className="secondary";saveBtn.textContent="保存";saveBtn.onclick=()=>save(p.blob,p.name);actions.append(saveBtn);
  if(p.blob.type==="image/png"&&navigator.clipboard&&typeof ClipboardItem!=="undefined"){
    const copy=document.createElement("button");copy.type="button";copy.className="secondary";copy.textContent="コピー";
    copy.onclick=async()=>{try{await navigator.clipboard.write([new ClipboardItem({"image/png":p.blob})]);copy.textContent="完了";setTimeout(()=>copy.textContent="コピー",1200)}catch{status("画像をコピーできません。ブラウザの権限を確認するか、保存してください。",true)}};actions.append(copy);
  }
  details.append(label,meta,actions);card.append(zoom,details);$("grid").append(card);
}
function save(blob,name){
  const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function releasePreview(){
  if(S.previewUrl)URL.revokeObjectURL(S.previewUrl);S.previewUrl=null;S.preview=null;$("previewImage").removeAttribute("src");
}
function closePreview(){if($("preview").open)$("preview").close();releasePreview()}
function showPreview(p){
  closePreview();S.preview=p;S.previewUrl=URL.createObjectURL(p.blob);$("previewTitle").textContent=p.number+"ページ · "+p.w+" × "+p.h+" px";$("previewImage").src=S.previewUrl;$("previewImage").alt=p.number+"ページ";$("preview").showModal();
}
$("preview").addEventListener("close",()=>{if(!$("preview").open)releasePreview()});
$("closePreview").onclick=closePreview;$("previewSave").onclick=()=>{if(S.preview)save(S.preview.blob,S.preview.name)};
$("choose").onclick=()=>$("file").click();
$("file").onchange=e=>{const file=e.target.files[0];e.target.value="";void openFile(file)};
$("clear").onclick=()=>void clear();
$("settings").addEventListener("change",sync);
$("convert").onclick=()=>void convert();
$("cancel").onclick=()=>{
  if(!["load","convert"].includes(S.phase))return;
  S.cancelled=true;$("cancel").disabled=true;status("処理を中止しています…");
  if(S.phase==="load"&&S.loading)void S.loading.destroy().catch(()=>{});
  if(S.render)try{S.render.cancel()}catch{}
};
$("all").onclick=()=>{
  const on=S.pages.some(p=>!p.selected);for(const p of S.pages){p.selected=on;p.box.checked=on;p.card.classList.toggle("selected",on)}updateResults();
};
$("download").onclick=async()=>{
  if(S.phase!=="idle")return;
  const chosen=S.pages.filter(p=>p.selected);if(!chosen.length)return;
  if(chosen.length===1){save(chosen[0].blob,chosen[0].name);return}
  S.phase="zip";sync();status("ZIPを作成しています…");progress(0,100);
  try{
    const JSZip=await zipEngine(),z=new JSZip();
    for(const p of chosen)z.file(p.name,p.blob);
    const data=await z.generateAsync({type:"blob",compression:"STORE"},m=>progress(m.percent,100));
    save(data,S.base+"_images.zip");status(chosen.length+"枚のZIPを作成しました。");
  }catch(e){status("ZIPの作成に失敗しました。枚数を減らして再度お試しください。",true)}
  finally{progress(0,1,false);S.phase="idle";sync()}
};
const drop=$("drop");
for(const type of ["dragenter","dragover"])drop.addEventListener(type,e=>{e.preventDefault();if(S.phase==="idle")drop.classList.add("over")});
for(const type of ["dragleave","drop"])drop.addEventListener(type,e=>{e.preventDefault();drop.classList.remove("over")});
drop.addEventListener("drop",e=>{if(e.dataTransfer.files.length>1){if(S.phase==="idle")status("PDFは1ファイルずつ選択してください。",true);return}void openFile(e.dataTransfer.files[0])});
window.addEventListener("dragover",e=>e.preventDefault());window.addEventListener("drop",e=>e.preventDefault());
sync();
