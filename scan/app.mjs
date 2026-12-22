import {$,check,choice,encode,render,say,setup} from "../tools/io.mjs";
import {fresh,full,paint,suggest} from "./core.mjs";

const fields=Object.keys(full());
const sheet=$("sheet");
let pages=[],index=0,current,drag,pending=new Set();
const state=()=>pages[index];
const radio=(name,value)=>{document.querySelector('input[name="'+name+'"][value="'+value+'"]').checked=true;};

async function preview(pdf,no,signal) {
  const page=await pdf.getPage(no);
  try {
    const base=page.getViewport({scale:1});
    const dpi=Math.min(180,72*999/Math.max(base.width,base.height));
    return await render(page,dpi,undefined,1000000,signal);
  } finally {page.cleanup();}
}
function draw() {
  const view=choice("view");
  sheet.classList.toggle("frame",view==="frame");
  $("instructions").hidden=view!=="frame";
  if(view==="original") {
    sheet.width=current.canvas.width;
    sheet.height=current.canvas.height;
    sheet.getContext("2d").drawImage(current.canvas,0,0);
  } else {
    paint(current.canvas,sheet,state(),view==="frame");
  }
  if (view==="after") pending.delete(index);
  const missing=Array.from(pending,n=>n+1);
  $("pending").hidden=!missing.length;
  $("pending").textContent="仕上がりを確認してください。残りのページ番号　"+missing.join("、");
  $("make").disabled=!!missing.length;
}
function sync(view) {
  const s=state(),p=s.proposal;
  if(view) radio("view",view);
  radio("tone",s.tone);
  $("angle").value=s.angle;
  $("threshold").value=$("level").value=s.threshold;
  $("shadow").value=$("shadowLevel").value=s.shadow;
  $("binary").hidden=s.tone!=="bw";
  for(const key of fields) $(key).value=s.box[key];
  const warning=[];
  if (p?.blank) warning.push("余白の境界を検出できませんでした。");
  if (p?.small) warning.push("候補が用紙の60%未満です。");
  if (p?.outside) warning.push("四隅の点や薄い線が候補の外にある可能性があります。");
  if (p?.hold && !s.manual) warning.push("自動で切らず、全体を残しました。");
  if (s.manual) warning.push("赤色の枠外に必要な印や文字がないか、枠の調整画面で確認してください。");
  $("hint").hidden=!warning.length;
  $("hint").textContent=warning.join("");
  $("accept").hidden=!p?.hold||s.manual;
  $("prev").disabled=index===0;
  $("forward").disabled=index===pages.length-1;
  $("position").textContent=(index+1)+" / "+pages.length;
  draw();
}
async function show(pdf,n,signal) {
  const next=await preview(pdf,n+1,signal);
  signal?.throwIfAborted();
  if(current) current.canvas.width=current.canvas.height=0;
  current=next;
  index=n;
  sync();
}
const {run,clear}=setup("scan",async pdf=>{
  pages=Array.from({length:pdf.numPages},fresh);
  pending.clear();
  $("fixed").checked=false;
  $("copySettings").hidden=pages.length<2;
  radio("view","frame");
  await show(pdf,0);
});
$("prev").onclick=()=>run(({pdf,signal})=>show(pdf,index-1,signal),false,false);
$("forward").onclick=()=>run(({pdf,signal})=>show(pdf,index+1,signal),false,false);
$("reset").onclick=()=>{clear(); pages[index]=fresh();pending.delete(index);sync("frame");};
function adjust(angle) {
  if (state().manual && !confirm("手動で指定した枠を解除して計算し直しますか？")) return sync();
  clear();
  Object.assign(state(),suggest(current.canvas,angle,current.base.width),{auto:angle==null});
  sync("frame");
}
$("auto").onclick=()=>adjust(null);
$("angle").onchange=e=>{
  if(e.target.value && e.target.checkValidity()) adjust(e.target.valueAsNumber);
  else { say("角度は−5から5まで、0.25刻みで指定してください。");sync(); }
};
function setBox(box) {
  if (box.right-box.left<1||box.bottom-box.top<1) return sync();
  clear();
  Object.assign(state(),{box,manual:true});
  sync("frame");
}
$("whole").onclick=()=>setBox(full());
$("accept").onclick=()=>setBox(state().proposal.box);
for (const key of fields) $(key).onchange=e=>{
  if(!e.target.value||!e.target.checkValidity()) return sync();
  setBox({...state().box,[key]:e.target.valueAsNumber});
};
for(const el of document.querySelectorAll('[name="view"]')) el.onchange=draw;
for(const el of document.querySelectorAll('[name="tone"]')) el.onchange=()=>{
  state().tone=choice("tone");
  sync("after");
};

$("shadow").oninput=e=>{state().shadow=e.target.valueAsNumber;sync("after");};
$("threshold").oninput=e=>{state().threshold=e.target.valueAsNumber;sync("after");};
sheet.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0||choice("view")!=="frame")return;
  const r=sheet.getBoundingClientRect(),b=state().box;
  for(const [x,y] of [["left","top"],["right","bottom"]]) {
    if(Math.hypot(e.clientX-r.left-b[x]*r.width/100,e.clientY-r.top-b[y]*r.height/100)<=32) {
      drag={id:e.pointerId,x,y};
      sheet.setPointerCapture(e.pointerId);
      break;
    }
  }
};
sheet.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return;
  const r=sheet.getBoundingClientRect();
  const percent=n=>Math.max(0,Math.min(100,Math.round(n*1000)/10));
  setBox({...state().box,[drag.x]:percent((e.clientX-r.left)/r.width),[drag.y]:percent((e.clientY-r.top)/r.height)});
};
sheet.onlostpointercapture=sheet.onpointercancel=sheet.onpointerup=e=>{if(drag?.id===e.pointerId)drag=null;};

$("copy").onclick=()=>{
  const fixed=$("fixed").checked,s=state();
  if(!confirm(fixed?"同じ用紙のページに角度と枠を複製しますか？ 全対象の仕上がり確認が必要です。":
    "ほかのページの手動設定を解除して色を反映します。"+(s.auto?"各ページで自動調整します。":"角度と余白は原稿のままになります。")))return;
  run(async({pdf,signal})=>{
    const next=pages.slice(),review=new Set(),skipped=[];
    const {width,height,rotation}=current.base;
    for(let i=0;i<pages.length;i++) {
      if(i===index)continue;
      signal.throwIfAborted();
      say("設定中 "+(i+1)+" / "+pages.length);
      const other=await preview(pdf,i+1,signal);
      try {
        if(fixed) {
          const b=other.base;
          if(b.rotation!==rotation||Math.abs(b.width-width)>.5||Math.abs(b.height-height)>.5) {
            skipped.push(i+1);
            if(pending.has(i))review.add(i);
            continue;
          }
          next[i]={...s,proposal:null,manual:true,auto:false};
          review.add(i);
        } else {
          next[i]={...fresh(),auto:s.auto,tone:s.tone,threshold:s.threshold,shadow:s.shadow};
          if(s.auto) Object.assign(next[i],suggest(other.canvas,null,other.base.width));
          if(next[i].proposal?.hold)review.add(i);
        }
      } finally {other.canvas.width=other.canvas.height=0;}
    }
    signal.throwIfAborted();
    pages=next;
    pending=review;
    if(fixed)pending.add(index);
    sync("after");
    say(skipped.length?"寸法や向きが異なるため対象外のページ　"+skipped.join("、"):"設定を反映しました。");
  });
};

$("make").onclick=()=>run(async ({pdf,signal,finish})=>{
  check(!pending.size,"すべての対象ページの仕上がりを確認してください。");
  const out=await window.PDFLib.PDFDocument.create();
  let total=0;
  for (const [i,s] of pages.entries()) {
    signal.throwIfAborted();
    say("補正中 "+(i+1)+" / "+pages.length);
    const page=await pdf.getPage(i+1),source=document.createElement("canvas"),target=document.createElement("canvas");
    try {
      const {base:{width,height}}=await render(page,180,source,6000000,signal);
      paint(source,target,s);
      source.width=source.height=0;
      const png=s.tone==="bw";
      const bytes=await encode(target,png?"image/png":"image/jpeg",.90);
      total+=bytes.length;
      check(total<=100*1024**2,"画像が100 MiBを超えました。ページを分けてください。");
      const image=await (png?out.embedPng(bytes):out.embedJpg(bytes));
      out.addPage([width,height]).drawImage(image,{x:0,y:0,width,height});
      await image.embed();
    } finally {
      page.cleanup();
      target.width=target.height=source.width=source.height=0;
    }
  }
  signal.throwIfAborted();
  const data=await out.save();
  signal.throwIfAborted();
  finish(data,"補正.pdf",pages.length+"ページの画像PDFです。薄い文字や端の印も確認してください。");
});
window.addEventListener("pagehide",()=>{
  pages=[];pending.clear();sheet.width=sheet.height=0;
  if(current)current.canvas.width=current.canvas.height=0;
  current=null;
});
