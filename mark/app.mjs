import {$,choice,check,say,render,encode,setup} from "../tools/io.mjs";
import {draw} from "./core.mjs";

const canvas=$("canvas"), ctx=canvas.getContext("2d",{alpha:false});
const base=document.createElement("canvas");
let index, width, marks, redo, drag;
function refresh() {
  ctx.drawImage(base,0,0);
  const current=marks[index].slice();
  if (drag) current.push(drag);
  draw(ctx,current,width);
  $("position").textContent=(index+1)+" / "+marks.length;
  $("prev").disabled=!index;
  $("nextPage").disabled=index===marks.length-1;
  $("undo").disabled=!marks[index].length;
  $("redo").disabled=!redo[index].length;
  const all=marks.flat();
  $("count").textContent="全体で"+all.length+"件（黒塗り"+all.filter(m=>m.kind==="black").length+"件）";
  $("make").disabled=!all.length || !!drag;
}

async function show(pdf,n) {
  const page=await pdf.getPage(n+1);
  const preview=await render(page,180);
  page.cleanup();
  index=n;
  drag=null;
  width=preview.base.width;
  canvas.width=base.width=preview.canvas.width;
  canvas.height=base.height=preview.canvas.height;
  base.getContext("2d").drawImage(preview.canvas,0,0);
  preview.canvas.width=preview.canvas.height=0;
  refresh();
  canvas.parentElement.scrollTo(0,0);
}

const {run,clear}=setup("mark",async pdf=>{
  marks=Array.from({length:pdf.numPages},()=>[]);
  redo=marks.map(()=>[]);
  await show(pdf,0);
});
$("prev").onclick=()=>run(({pdf})=>show(pdf,index-1),false);
$("nextPage").onclick=()=>run(({pdf})=>show(pdf,index+1),false);
$("zoom").onchange=()=>canvas.classList.toggle("zoom",$("zoom").checked);
function hint() {
  const kind=choice("pen");
  $("writing").hidden=kind!=="text";
  canvas.classList.toggle("pan",kind==="pan");
  if (kind==="pan") {
    $("hint").textContent="指やマウスで原稿を移動できます。書き込みは追加されません。";
    return;
  }
  $("hint").textContent=kind==="text" ? "文字を入力して、置きたい位置をタップしてください。" :
    kind==="black" ? "隠す部分の左上から右下へ、余裕を持ってドラッグしてください。" :
    "ページの上をドラッグして書き込みます。";
}
$("palette").onchange=hint;
hint();

function point(e) {
  const box=canvas.getBoundingClientRect();
  const clamp=v=>Math.max(0,Math.min(1,v));
  return {x:clamp((e.clientX-box.left)/box.width),y:clamp((e.clientY-box.top)/box.height)};
}
let pan;
canvas.onpointerdown=e=>{
  if (drag || e.button!==0 || !e.isPrimary) return;
  const kind=choice("pen"), text=$("caption").value.trim(), size=$("size").valueAsNumber;
  if (kind==="pan") {
    if (e.pointerType==="mouse") {
      const view=canvas.parentElement;
      pan={id:e.pointerId,x:view.scrollLeft+e.clientX,y:view.scrollTop+e.clientY};
      canvas.setPointerCapture(e.pointerId);
    }
    return;
  }
  if (kind==="text" && (!text || !Number.isInteger(size) || !$("size").checkValidity())) {
    say("文字と8〜96の整数を入力してください。");
    $("caption").focus();
    return;
  }
  clear();
  const {x,y}=point(e);
  canvas.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,kind,text:kind==="text"?text:"",size,x,y,endX:x,endY:y};
  refresh();
};
canvas.onpointermove=e=>{
  if (pan?.id===e.pointerId) {
    canvas.parentElement.scrollTo(pan.x-e.clientX,pan.y-e.clientY);
    return;
  }
  if (drag?.id!==e.pointerId) return;
  const {x,y}=point(e);
  drag.endX=x;
  drag.endY=y;
  refresh();
};
canvas.onpointerup=e=>{
  if (drag?.id!==e.pointerId) return;
  canvas.onpointermove(e);
  const dx=Math.abs(drag.endX-drag.x)*canvas.width, dy=Math.abs(drag.endY-drag.y)*canvas.height;
  if (drag.kind==="text" || (drag.kind==="arrow" ? Math.hypot(dx,dy)>2 : dx>=1 && dy>=1)) {
    marks[index].push(drag);
    redo[index]=[];
  } else say("範囲が小さすぎます。ドラッグし直してください。");
  drag=null;
  refresh();
};
canvas.onlostpointercapture=canvas.onpointercancel=e=>{
  if (pan?.id===e.pointerId) pan=null;
  if (drag?.id===e.pointerId) { drag=null; refresh(); }
};
$("undo").onclick=()=>{ clear(); redo[index].push(marks[index].pop()); refresh(); };
$("redo").onclick=()=>{ clear(); marks[index].push(redo[index].pop()); refresh(); };

$("make").onclick=()=>run(async ({pdf,finish,signal})=>{
  // Never copy pages, metadata, links, annotations, text, or streams from the source.
  const out=await window.PDFLib.PDFDocument.create();
  let bytes=0;
  for (let i=0;i<marks.length;i++) {
    signal.throwIfAborted();
    say("画像に変換中 "+(i+1)+" / "+marks.length);
    const page=await pdf.getPage(i+1);
    const {canvas,ctx,base}=await render(page,180);
    draw(ctx,marks[i],base.width);
    const pixels=await encode(canvas,"image/png");
    page.cleanup();
    canvas.width=canvas.height=0;
    bytes+=pixels.length;
    check(bytes<=100*1024**2,"画像の合計が100 MiBを超えました。ページを分割してください。");
    const image=await out.embedPng(pixels);
    const sheet=out.addPage([base.width,base.height]);
    sheet.drawImage(image,{x:0,y:0,width:base.width,height:base.height});
    await image.embed();
  }
  const data=await out.save();
  signal.throwIfAborted();
  const hidden=marks.flat().filter(m=>m.kind==="black").length;
  finish(data,hidden?"黒塗り済み.pdf":"書き込み.pdf",
    "黒塗り "+hidden+"か所。保存したPDFを拡大して、隠し忘れがないか確認してください。",true);
});
