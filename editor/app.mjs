import {CDN,engine,zipEngine} from "../engines.mjs";
import {parsePages,safeBase} from "../image/core.mjs";
import {chunks,change,documentBytes} from "./core.mjs";

const $=id=>document.getElementById(id);
const tool=document.body.dataset.tool, photos=tool==="photos";
const MB=1024*1024;
let items=[], historyStack=[], source=null, base="写真", busy=false, output=null;
const selected=()=>items.filter(p=>p.selected);

function say(message,error=false) {
  $("status").textContent=message;
  $("status").classList.toggle("danger",error);
  if(error) $("status").focus();
}
function invalidate(){
  ToolboxTransfer.invalidate();
  if(output) URL.revokeObjectURL(output.url);
  output=null;
  $("download").removeAttribute("href");
  $("result").hidden=true;
}
function sync(){
  const n=selected().length;
  $("work").hidden=!items.length;
  $("count").textContent=items.length+"ページ中 "+n+"ページを選択";
  for(const key of ["rotate","remove","extract","none"]) $(key).disabled=!n;
  $("undo").disabled=!historyStack.length;
  $("all").disabled=n===items.length;
}
function draw(){
  const nodes=items.map((item,i)=>{
    const li=document.createElement("li");
    li.innerHTML='<label><span><input type="checkbox"> <b></b></span><img alt=""><small></small></label><div class="row"><button data-move="prev">← 前へ</button><button data-move="next">次へ →</button></div>';
    const input=li.querySelector("input"), img=li.querySelector("img");
    li.querySelector("b").textContent=(i+1)+"ページ";
    li.querySelector("small").textContent=item.name;
    input.checked=item.selected;
    img.src=item.thumb;
    img.className="turn"+item.turn;
    input.onchange=()=>{items[i]={...item,selected:input.checked};sync();invalidate()};
    for(const b of li.querySelectorAll("button")){
      const dir=b.dataset.move, to=i+(dir==="prev"?-1:1);
      b.disabled=!items[to];
      b.setAttribute("aria-label",(i+1)+"ページを"+(dir==="prev"?"前へ":"次へ"));
      b.onclick=()=>{
        edit(dir,i);
        const row=$("grid").children[to];
        const next=row.querySelector('[data-move="'+dir+'"]');
        (next.disabled?row.querySelector("input"):next).focus();
      };
    }
    return li;
  });
  $("grid").replaceChildren(...nodes);
  sync();
  invalidate();
}
function edit(action,index){
  try{
    const next=change(items,action,index);
    historyStack.push(items);
    if(historyStack.length>20) historyStack.shift();
    items=next;
    draw();
    say("変更しました。元のファイルは変わりません。");
  }catch(e){say(e.message,true)}
}
function choose(test){
  items=items.map((item,i)=>({...item,selected:test(i)}));
  draw();
}
$("all").onclick=()=>choose(()=>true);
$("none").onclick=()=>choose(()=>false);
$("rotate").onclick=()=>edit("rotate");
$("remove").onclick=()=>edit("remove");
$("undo").onclick=()=>{items=historyStack.pop();draw();say("1つ前に戻しました。")};
$("reset").onclick=()=>{
  if(!confirm("編集中の内容を消して最初からやり直しますか？"))return;
  items=[];historyStack=[];source=null;
  if(!photos) $("range").value="";
  draw();say("ファイルを選択してください。");$("choose").focus();
};
if(!photos) $("apply").onclick=()=>{
  try{
    const set=new Set(parsePages($("range").value,items.length));
    choose(i=>set.has(i+1));
    say("指定したページを選択しました。");
  }catch(e){say(e.message,true)}
};
$("work").oninput=invalidate;

async function run(fn){
  if(busy)return;
  busy=true;
  $("choose").disabled=true;
  if(photos) $("capture").disabled=true;
  $("work").inert=true;
  try{await fn()}catch(e){say(e.message,true)}
  finally{busy=false;$("choose").disabled=false;if(photos)$("capture").disabled=false;$("work").inert=false}
}

async function readPdf(file){
  if(!file.size || file.size>100*MB)throw Error("空のPDFまたは100 MiBを超えるPDFです。");
  const data=new Uint8Array(await file.arrayBuffer());
  let doc;
  try{doc=await PDFLib.PDFDocument.load(data,{updateMetadata:false})}
  catch{throw Error("PDFを開けません。破損やパスワード保護を確認してください。")}
  const count=doc.getPageCount();
  if(!count || count>200)throw Error("1〜200ページのPDFを選んでください。");
  const lib=await engine();
  const task=lib.getDocument({data:data.slice(),cMapUrl:CDN+"cmaps/",cMapPacked:true,standardFontDataUrl:CDN+"standard_fonts/",wasmUrl:CDN+"wasm/",isEvalSupported:false});
  const pages=[];
  try {
    const pdf=await task.promise;
    if(pdf.numPages!==count)throw Error("ページ数を確認できません。");
    for(let id=0;id<count;id++){
      say("ページを確認中 "+(id+1)+" / "+count);
      const pg=await pdf.getPage(id+1);
      const v=pg.getViewport({scale:1});
      const canvas=document.createElement("canvas");
      const vp=pg.getViewport({scale:260/Math.max(v.width,v.height)});
      canvas.width=Math.ceil(vp.width);canvas.height=Math.ceil(vp.height);
      await pg.render({canvasContext:canvas.getContext("2d"),viewport:vp}).promise;
      pages.push({id,name:"元の "+(id+1)+"ページ",thumb:canvas.toDataURL("image/jpeg",.85),turn:0,selected:false});
      canvas.width=0;pg.cleanup();
    }
  }finally{await task.destroy()}
  source=doc;items=pages;base=safeBase(file.name);$("range").value="";
}

async function photo(file,adjust){
  const {size,validatePhoto,confirmPhoto}=await import("../photos/camera.mjs");
  await validatePhoto(file);
  const url=URL.createObjectURL(file), img=new Image();
  let canvas=document.createElement("canvas");
  try{
    img.src=url;
    try {await img.decode();} catch {throw Error("画像を開けませんでした。JPEGかPNGを選んでください。");}
    // Image.decode() already respects EXIF orientation. Never apply it again.
    Object.assign(canvas,size(img.naturalWidth,img.naturalHeight));
    const ctx=canvas.getContext("2d",{alpha:false});
    ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    img.removeAttribute("src");
    if(adjust) {
      const edited=await confirmPhoto(canvas);
      if(!edited)return null;
      canvas.width=canvas.height=0;
      canvas=edited;
    }
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.94));
    if(!blob)throw Error("画像を変換できませんでした。");
    const small=document.createElement("canvas");
    Object.assign(small,size(canvas.width,canvas.height,240));
    small.getContext("2d").drawImage(canvas,0,0,small.width,small.height);
    const thumb=small.toDataURL();
    small.width=small.height=0;
    return {name:file.name,size:file.size,bytes:new Uint8Array(await blob.arrayBuffer()),thumb,turn:0,selected:false};
  }finally{URL.revokeObjectURL(url);canvas.width=canvas.height=0;}
}
function load(files,captured=false){
  if(!files.length||busy||!window.PDFLib)return;
  if(!photos&&files.length!==1)return say("PDFを1つずつ選択してください。",true);
  if(!photos&&items.length&&!confirm("編集中のPDFを置き換えますか？"))return;
  return run(async()=>{
    say("読み込み中…");
    if(photos){
      invalidate();
      const all=items.concat(files);
      if(all.length>50||all.reduce((n,f)=>n+f.size,0)>80*MB)throw Error("合計50枚・80 MiB以内で選んでください。");
      const batch=[];
      let total=items.reduce((n,p)=>n+p.bytes.length,0);
      const adjust=captured||$("askAdjust").checked;
      for(const f of files){
        const page=await photo(f,adjust);
        if(!page)return say("今回の追加を中止しました。すでにある画像はそのままです。");
        total+=page.bytes.length;
        if(total>100*MB)throw Error("画像の変換後の容量が大きすぎます。枚数を減らしてください。");
        batch.push(page);
      }
      items=items.concat(batch);
    }else await readPdf(files[0]);
    historyStack=[];draw();say("読み込みました。保存する順番に並んでいます。");
  });
}

async function generate(mode){
  await run(async()=>{
    invalidate();
    const list=mode==="extract"?selected():items;
    const split=mode==="split";
    const groups=split?chunks(list,$("step").valueAsNumber):[list];
    const zip=split?new (await zipEngine())():null;
    let blob,total=0;
    for(const [i,group] of groups.entries()){
      say("PDFを作成中 "+(i+1)+" / "+groups.length);
      const bytes=await documentBytes(PDFLib,source,group,!!document.querySelector('[value="fit"]:checked'));
      total+=bytes.length;
      if(total>150*MB)throw Error("出力が150 MiBを超えました。ページ数を減らしてください。");
      if(zip)zip.file(base+"_"+String(i+1).padStart(3,"0")+".pdf",bytes);
      else blob=new Blob([bytes],{type:"application/pdf"});
    }
    if(zip)blob=await zip.generateAsync({type:"blob"});
    const name=base+({split:"_分割.zip",extract:"_抽出.pdf",make:photos?".pdf":"_編集.pdf"})[mode];
    output={blob,name,url:URL.createObjectURL(blob)};
    $("download").href=output.url;$("download").download=name;
    $("download").textContent=name+" を保存";
    $("next").hidden=split;$("result").hidden=false;
    say(split?groups.length+"件をZIPにまとめました。":list.length+"ページのPDFができました。");
  });
  if(output)$("download").focus();
}
for(const key of ["make","extract","split"])if($(key))$(key).onclick=()=>generate(key);
$("choose").onclick=()=>$("file").click();
$("file").onchange=e=>{const files=Array.from(e.target.files);e.target.value="";load(files)};
window.ondragover=e=>{e.preventDefault();$("drop").classList.add("over")};
window.ondragleave=()=>$("drop").classList.remove("over");
window.ondrop=e=>{e.preventDefault();$("drop").classList.remove("over");load(Array.from(e.dataTransfer.files))};
if(window.PDFLib){
  $("choose").disabled=false;
  if(photos){
    $("capture").disabled=false;
    $("capture").onclick=()=>$("camera").click();
    $("camera").onchange=e=>{const files=Array.from(e.target.files);e.target.value="";load(files,true)};
  }
  say("ファイルを選択してください。");
  ToolboxTransfer.buttons(tool,()=>output&&output.name.endsWith(".pdf")&&[new File([output.blob],output.name,{type:"application/pdf"})]);
  ToolboxTransfer.receive(tool,load);
}else say("PDF処理プログラムを読み込めません。通信状態を確認して再読み込みしてください。",true);

window.addEventListener("pagehide",()=>{
  invalidate();
  items=[];historyStack=[];source=null;
  $("grid").replaceChildren();
});
