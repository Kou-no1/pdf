import {$,choice,say,render,setup} from "../tools/io.mjs";
import {flatten} from "../tools/flatten.mjs";
import {review} from "./review.mjs";
import {copyControls} from "./copy.mjs";
import {draw,blackBox,discardCopies} from "./core.mjs";

const canvas=$("canvas"), ctx=canvas.getContext("2d",{alpha:false});
const base=document.createElement("canvas");
let index, width, height, marks, redo, drag;
let batches=[], serial=0;
const maskCount=()=>marks.flat().filter(m=>m.kind==="black").length;
function update() {
  copies.update(marks,index,batches);
  refresh();
}
function change(fn) {
  const count=maskCount();
  clear();
  fn();
  if(maskCount()) $("noMask").hidden=true;
  else if(count) $("noMask").hidden=false;
  update();
}
function append(mark) {
  change(()=>{
    marks[index].push({...mark,uid:++serial});
    redo[index]=[];
  });
}
function margin() {
  return $("margin").valueAsNumber;
}
function marginOk() {
  if($("margin").checkValidity() && Number.isFinite(margin()))return true;
  say("余裕は0〜5 mmで指定してください。");
  $("margin").focus();
  return false;
}

function refresh() {
  ctx.drawImage(base,0,0);
  const current=marks[index].slice();
  if (drag) {
    if(drag.kind!=="black")current.push(drag);
    else if(drag.x!==drag.endX && drag.y!==drag.endY)current.push(blackBox(drag,{width,height},drag.margin));
  }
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

async function show(pdf,n,signal) {
  const page=await pdf.getPage(n+1);
  let preview;
  try {preview=await render(page,180,undefined,6000000,signal);}
  finally {page.cleanup();}
  index=n;
  drag=null;
  width=preview.base.width;
  height=preview.base.height;
  canvas.width=base.width=preview.canvas.width;
  canvas.height=base.height=preview.canvas.height;
  base.getContext("2d").drawImage(preview.canvas,0,0);
  preview.canvas.width=preview.canvas.height=0;
  update();
  canvas.parentElement.scrollTo(0,0);
}

const {run,clear}=setup("mark",async pdf=>{
  batches=[];
  $("caption").value=$("copyRange").value="";
  $("noMask").hidden=true;
  marks=Array.from({length:pdf.numPages},()=>[]);
  redo=marks.map(()=>[]);
  await show(pdf,0);
},{onClear:()=>{proof.dispose();copies.reset();}});
const proof=review(run,n=>run(async ({pdf,signal})=>{
  await show(pdf,n,signal);
  $("settings").focus();
  say("修正後にもう一度PDFを作成してください。");
}));
const copies=copyControls({
  run,
  apply(mask,targets) {
    change(()=>{
      const batch=++serial;
      batches.push({batch,origin:index+1,count:targets.length});
      for(const no of targets) {
        marks[no-1].push({...mask,uid:++serial,batch});
        redo[no-1]=[];
      }
    });
    say(targets.length+"ページに複製しました。");
  },
  undo(batch) {
    change(()=>{
      marks=discardCopies(marks,batch);
      redo=discardCopies(redo,batch);
      batches=batches.filter(entry=>entry.batch!==batch);
    });
  }
});
$("prev").onclick=()=>run(({pdf,signal})=>show(pdf,index-1,signal),false,false);
$("nextPage").onclick=()=>run(({pdf,signal})=>show(pdf,index+1,signal),false,false);
$("zoom").onchange=()=>canvas.classList.toggle("zoom",$("zoom").checked);
function hint() {
  const kind=choice("pen");
  $("writing").hidden=kind!=="text";
  $("blackTool").hidden=kind!=="black";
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
  if(kind==="black" && !marginOk())return;
  clear();
  const {x,y}=point(e);
  canvas.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,kind,margin:margin(),text:kind==="text"?text:"",size,x,y,endX:x,endY:y};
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
    const mark=drag;
    drag=null;
    append(mark.kind==="black" ? blackBox(mark,{width,height},mark.margin) : mark);
  } else say("範囲が小さすぎます。ドラッグし直してください。");
  drag=null;
  refresh();
};
canvas.onlostpointercapture=canvas.onpointercancel=e=>{
  if (pan?.id===e.pointerId) pan=null;
  if (drag?.id===e.pointerId) { drag=null; refresh(); }
};
$("addMask").onclick=()=>{
  if(!marginOk())return;
  const fields=["leftEdge","topEdge","rightEdge","bottomEdge"].map($);
  const [x,y,endX,endY]=fields.map(el=>el.valueAsNumber/100);
  if(fields.some(el=>!el.checkValidity()||!Number.isFinite(el.valueAsNumber))||x>=endX||y>=endY){
    say("0〜100%の範囲で、左より右、上より下の値を大きくしてください。");
    $("leftEdge").focus();
    return;
  }
  append(blackBox({x,y,endX,endY},{width,height},margin()));
  canvas.scrollIntoView({block:"nearest"});
};
$("undo").onclick=()=>change(()=>redo[index].push(marks[index].pop()));
$("redo").onclick=()=>change(()=>marks[index].push(redo[index].pop()));

$("make").onclick=()=>run(async ({pdf,finish,signal})=>{
  const bytes=await flatten({
    purpose:"mark",format:"png",dpi:180,pdf,signal,pageNos:marks.map((_,i)=>i+1),
    paint:({ctx,base,pageNo})=>draw(ctx,marks[pageNo-1],base.width),
    onProgress:(i,total)=>say("画像に変換中 "+i+" / "+total)
  });
  signal.throwIfAborted();
  const count=maskCount();
  if (count)await proof.begin(bytes,count,marks.length,signal);
  else finish(bytes,"書き込み.pdf","黒塗りはありません。共有前に内容を確認してください。",true);
});

window.addEventListener("pagehide",()=>{
  base.width=base.height=canvas.width=canvas.height=0;
  $("caption").value=$("copyRange").value="";
  marks=redo=drag=null;
  batches=[];
  copies.update([[]],0,[]);
});
