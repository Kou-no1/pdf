import {scoring} from "./score.mjs";
import {fitStamp,stampMark,localDate,signaturePad} from "./stamps.mjs";
import {preflight} from "./check.mjs";
import {$,choice,say,render,setup} from "../tools/io.mjs";
import {flatten} from "../tools/flatten.mjs";
import {review} from "./review.mjs";
import {copyControls} from "./copy.mjs";
import {history,pushPoint,bounds,move,hit} from "./pen.mjs";
import {draw,blackBox} from "./core.mjs";

const canvas=$("canvas"), ctx=canvas.getContext("2d",{alpha:false});
const base=document.createElement("canvas");
let index, width, height, marks, histories, drag, selected;
const titles={ink:"手書き",rect:"四角",text:"文字",arrow:"矢印",highlight:"蛍光ペン",circle:"赤丸"};
const active=()=>marks[index].find(m=>m.uid===selected);
function list() {
  if ($("editTool").hidden)return;
  const current=active();
  if(!current) selected=null;
  const entries=marks[index].filter(m=>m.kind!=="black");
  $("annotations").replaceChildren(...entries.map((m,i)=>{
    const btn=document.createElement("button");
    btn.textContent=(i+1)+" "+(m.grade?"問"+m.grade.number+"の採点印":m.kind==="stamp"?m.label:titles[m.kind]);
    btn.setAttribute("aria-pressed",String(selected===m.uid));
    btn.onclick=()=>{selected=m.uid;list();refresh();canvas.focus();};
    return btn;
  }));
  if(!entries.length)$("annotations").textContent="このページに選択できる注釈はありません。";
  $("removeMark").disabled=!current;
  $("editStamp").hidden=current?.kind!=="stamp";
  if(current?.kind==="stamp")$("editStampSize").value=current.size;
  $("rectSize").hidden=current?.kind!=="rect";
  if(current?.kind==="rect"){
    $("rectW").value=(Math.abs(current.endX-current.x)*width).toFixed(2);
    $("rectH").value=(Math.abs(current.endY-current.y)*height).toFixed(2);
  }
}
function replace(mark) {
  change(()=>histories[index].put(mark));
}
function remove(mark) {
  change(()=>histories[index].put(null,mark.uid));
}
let batches=[], serial=0;
const maskCount=()=>marks.flat().filter(m=>m.kind==="black").length;
function update() {
  copies.update(marks,index,batches);
  checks.sync();
  list();
  refresh();
}
function change(fn) {
  const count=maskCount();
  clear();
  fn();
  scores.sync();
  if(maskCount()) $("noMask").hidden=true;
  else if(count) $("noMask").hidden=false;
  update();
}
function append(mark) {
  const next={...mark,uid:++serial};
  checks.added(next);
  replace(next);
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
    if (drag.kind==="select")current[current.indexOf(drag.original)]=drag.preview;
    else if(drag.kind!=="black" && drag.kind!=="eraser" && drag.kind!=="stamp" && drag.kind!=="score")current.push(drag);
    else if(drag.kind==="black" && drag.x!==drag.endX && drag.y!==drag.endY)current.push(blackBox(drag,{width,height},drag.margin));
  }
  draw(ctx,scores.decorate(ctx,current,index,{width,height}),width);
  const focus=current.find(m=>m.uid===selected);
  if(focus) {
    const b=bounds(focus), w=canvas.width,h=canvas.height;
    ctx.save();
    ctx.strokeStyle="#009482";
    ctx.lineWidth=Math.max(2,w/350);
    ctx.setLineDash([10,5]);
    ctx.strokeRect(b.x*w-4,b.y*h-4,(b.endX-b.x)*w+8,(b.endY-b.y)*h+8);
    ctx.restore();
  }
  $("position").textContent=(index+1)+" / "+marks.length;
  $("prev").disabled=!index;
  $("nextPage").disabled=index===marks.length-1;
  $("undo").disabled=!!drag || !histories[index].canUndo;
  $("redo").disabled=!!drag || !histories[index].canRedo;
  const all=marks.flat();
  $("count").textContent="全体で"+all.length+"件（黒塗り"+all.filter(m=>m.kind==="black").length+"件）";
  $("make").disabled=!all.length || !!drag || checks.blocked() || scores.blocked();
}

async function show(pdf,n,signal) {
  const page=await pdf.getPage(n+1);
  let preview;
  try {preview=await render(page,180,undefined,6000000,signal);}
  finally {page.cleanup();}
  resetStampInput();
  index=n;
  selected=null;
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
  $("stampDate").value=localDate();
  $("caption").value=$("copyRange").value="";
  $("noMask").hidden=true;
  marks=Array.from({length:pdf.numPages},()=>[]);
  histories=marks.map(history);
  checks.reset(pdf.numPages);
  scores.reset();
  await show(pdf,0);
},{onClear:()=>{proof.dispose();copies.reset();}});
const checks=preflight({run,clear,show,refresh,append,getIndex:()=>index,getMarks:()=>marks,getSize:()=>({width,height})});
const scores=scoring({change,refresh,clear,getPages:()=>marks,getHistories:()=>histories,
  getIndex:()=>index,getSize:()=>({width,height})});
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
        histories[no-1].put({...mask,uid:++serial,batch});
      }
    });
    say(targets.length+"ページに複製しました。");
  },
  undo(batch) {
    change(()=>{
      histories.forEach(h=>h.discard(batch));
      batches=batches.filter(entry=>entry.batch!==batch);
    });
  }
});
$("prev").onclick=()=>run(({pdf,signal})=>show(pdf,index-1,signal),false,false);
$("nextPage").onclick=()=>run(({pdf,signal})=>show(pdf,index+1,signal),false,false);
$("zoom").onchange=()=>canvas.classList.toggle("zoom",$("zoom").checked);
const pad=signaturePad($("signPad"),$("signState"));
function resetStampInput(){
  pad.clear();
  $("stampError").textContent="";
}
function stampControls() {
  resetStampInput();
  $("signPanel").hidden=choice("stampKind")!=="sign";
  $("datePanel").hidden=choice("stampKind")!=="date";
}
$("stampPanel").onchange=e=>{if(e.target.name==="stampKind")stampControls();};
$("clearSign").onclick=resetStampInput;
$("stampToday").onclick=()=>$("stampDate").value=localDate();
function placeStamp(position) {
  try {
    const m=stampMark({stamp:choice("stampKind"),date:$("stampDate").value,
      lines:pad.read(),size:$("stampSize").valueAsNumber,x:position?.x??0,y:position?.y??0},{width,height});
    if(!position) {
      const dx=(1-m.endX)/2,dy=(1-m.endY)/2;
      append(move(m,dx,dy));
    } else append(m);
    resetStampInput();
    canvas.focus();
    canvas.scrollIntoView({block:"nearest"});
  } catch(e) {
    $("stampError").textContent=e.message;
    $("stampError").scrollIntoView({block:"nearest"});
  }
}
$("placeStamp").onclick=()=>placeStamp();
$("resizeStamp").onclick=()=>{
  const mark=active();
  if(mark?.kind!=="stamp")return;
  try {
    replace(fitStamp(mark,$("editStampSize").valueAsNumber,{width,height}));
    canvas.focus();
  } catch(e) {say(e.message);$("status").focus();}
};
function hint() {
  const kind=choice("pen");
  drag=null;
  selected=null;
  $("scorePanel").hidden=kind!=="score";
  $("stampPanel").hidden=kind!=="stamp";
  stampControls();
  $("strokeOptions").hidden=kind!=="ink" && kind!=="rect";
  $("editTool").hidden=kind!=="select";
  if(marks) {list();refresh();}
  $("writing").hidden=kind!=="text";
  $("blackTool").hidden=kind!=="black";
  canvas.classList.toggle("pan",kind==="pan");
  if (kind==="pan") {
    $("hint").textContent="指やマウスで原稿を移動できます。書き込みは追加されません。";
    return;
  }
  $("hint").textContent=kind==="score" ? "全問の採点後、下の一覧で合計を確定してください。" :
    kind==="stamp" ? "紙面をタップして印を置きます。「選択・移動」で位置と大きさを変えられます。" :
    kind==="select" ? "一覧または紙面から選び、ドラッグか矢印キーで移動します。Shift＋矢印で10pt移動します。" :
    kind==="eraser" ? "追加した注釈をタップすると1件ずつ消せます。黒塗りと原稿は消せません。" :
    kind==="text" ? "文字を入力して、置きたい位置をタップしてください。" :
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
let pan,prior=0;
function cancelDrawing() {
  drag=null;
  if(marks && !$("work").hidden)refresh();
}
document.addEventListener("visibilitychange",()=>{if(document.hidden)cancelDrawing()});
window.addEventListener("blur",cancelDrawing);
document.addEventListener("pointerdown",e=>{
  if(!e.isPrimary && drag)cancelDrawing();
},true);
canvas.onkeydown=e=>{
  const m=active();
  const delta={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
  if(!delta || !m || drag || e.ctrlKey || e.metaKey || e.altKey)return;
  e.preventDefault();
  const amount=e.shiftKey?10:1;
  replace(move(m,amount*delta[0]/width,amount*delta[1]/height));
};
$("removeMark").onclick=()=>{if(active())remove(active());};
$("resizeRect").onclick=()=>{
  const m=active();
  if(m?.kind!=="rect")return;
  const b=bounds(m);
  const w=$("rectW").valueAsNumber/width,h=$("rectH").valueAsNumber/height;
  if(!(w>0 && h>0 && w<=1 && h<=1)) {
    say("用紙に収まる幅と高さを入力してください。");
    $("rectW").focus();
    return;
  }
  const x=Math.min(b.x,1-w), y=Math.min(b.y,1-h);
  replace({...m,x,y,endX:x+w,endY:y+h});
};
const currentMask=()=>marks[index].filter(m=>m.kind==="black")[Number(choice("mask"))];
const adjusted=["adjustLeft","adjustTop","adjustRight","adjustBottom"].map($);
$("maskList").onchange=()=>$("adjustOptions").hidden=true;
$("removeMask").onclick=()=>{
  if(confirm("選んだ黒枠を削除しますか？ 隠していた情報が見えるようになります。"))remove(currentMask());
};
$("adjustMask").onclick=()=>{
  const m=currentMask();
  adjusted.forEach((input,i)=>input.value=[m.x,m.y,m.endX,m.endY][i]*100);
  $("maskError").textContent="";
  $("adjustOptions").hidden=false;
  adjusted[0].focus();
};
$("updateMask").onclick=()=>{
  const [x,y,endX,endY]=adjusted.map(el=>el.valueAsNumber/100);
  if(!(x>=0 && y>=0 && endX<=1 && endY<=1 && x<endX && y<endY)){
    $("maskError").textContent="左より右、上より下の値を大きくしてください（0〜100%）。";
    return;
  }
  if(confirm("黒枠を変更しますか？ 変更後の範囲を再確認してください。")){
    replace({...currentMask(),x,y,endX,endY});
    canvas.scrollIntoView({block:"nearest"});
  }
};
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
  const {x,y}=point(e);
  if(kind==="stamp" || kind==="score"){
    drag={kind,id:e.pointerId,x,y};
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if(kind==="select" || kind==="eraser") {
    const box=canvas.getBoundingClientRect();
    const m=hit(marks[index],{x,y},{width:box.width,height:box.height,ptWidth:width});
    selected=kind==="select" ? m?.uid : null;
    if(m) {
      drag={kind,id:e.pointerId,x,y,original:m,preview:m};
      canvas.setPointerCapture(e.pointerId);
      canvas.focus({preventScroll:true});
    } else list();
    refresh();
    return;
  }
  if((kind==="ink" || kind==="rect") && (!$("penWidth").checkValidity() || !Number.isFinite($("penWidth").valueAsNumber))){
    $("penWidth").focus();
    say("線の太さは1〜12ptで指定してください。");
    return;
  }
  clear();
  canvas.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,kind,margin:margin(),text:kind==="text"?text:"",size,x,y,endX:x,endY:y};
  if(kind==="ink" || kind==="rect") {
    drag.color=choice("color");
    drag.penWidth=$("penWidth").valueAsNumber;
  }
  if(kind==="ink") {
    prior=marks[index].reduce((n,m)=>n+(m.points?.length||0),0);
    if(prior>=100000){overflow();return;}
    drag.points=[{x,y}];
  }
  refresh();
};
function overflow() {
  cancelDrawing();
  say("描画できる点の上限に達したため、この線を取り消しました。線を短くするか、ほかの線を削除してください。");
  $("status").focus();
}
canvas.onpointermove=e=>{
  if (pan?.id===e.pointerId) {
    canvas.parentElement.scrollTo(pan.x-e.clientX,pan.y-e.clientY);
    return;
  }
  if (drag?.id!==e.pointerId) return;
  const {x,y}=point(e);
  if(drag.kind==="select")drag.preview=move(drag.original,x-drag.x,y-drag.y);
  if(drag.kind==="ink" && !pushPoint(drag.points,{x,y},canvas.getBoundingClientRect(),prior)){overflow();return;}
  drag.endX=x;
  drag.endY=y;
  refresh();
};
canvas.onpointerup=e=>{
  if (drag?.id!==e.pointerId) return;
  canvas.onpointermove(e);
  if(!drag)return;
  if(drag.kind==="score"){
    drag=null;
    refresh();
    scores.place(point(e));
    return;
  }
  if(drag.kind==="stamp"){
    drag=null;
    refresh();
    placeStamp(point(e));
    return;
  }
  if(drag.kind==="select" || drag.kind==="eraser"){
    const {kind,original,preview}=drag;
    drag=null;
    if(kind==="eraser")remove(original);
    else if(original.x!==preview.x || original.y!==preview.y)replace(preview);
    else {list();refresh();}
    return;
  }
  const dx=Math.abs(drag.endX-drag.x)*canvas.width, dy=Math.abs(drag.endY-drag.y)*canvas.height;
  if (drag.kind==="text" || drag.kind==="ink" || (drag.kind==="arrow" ? Math.hypot(dx,dy)>2 : dx>=1 && dy>=1)) {
    const mark=drag;
    drag=null;
    if(mark.kind==="text") {
      ctx.save();
      ctx.font="bold "+mark.size+"px sans-serif";
      const w=ctx.measureText(mark.text).width/width,h=mark.size*1.2/height;
      ctx.restore();
      if(w>1 || h>1){say("文字を短くするか小さくしてください。");refresh();return;}
      mark.x=Math.min(mark.x,1-w);mark.y=Math.min(mark.y,1-h);
      mark.endX=mark.x+w;mark.endY=mark.y+h;
    }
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
$("undo").onclick=()=>change(()=>histories[index].undo());
$("redo").onclick=()=>change(()=>histories[index].redo());

$("make").onclick=()=>run(async ({pdf,finish,signal})=>{
  if(scores.blocked() || checks.blocked()) {
    say("採点と隠す候補の確認を完了してください。");
    return;
  }
  const bytes=await flatten({
    purpose:"mark",format:"png",dpi:180,pdf,signal,pageNos:marks.map((_,i)=>i+1),
    paint:({ctx,base,pageNo})=>draw(ctx,scores.decorate(ctx,marks[pageNo-1],pageNo-1,base),base.width),
    onProgress:(i,total)=>say("画像に変換中 "+i+" / "+total)
  });
  signal.throwIfAborted();
  const count=maskCount();
  if (count)await proof.begin(bytes,count,marks.length,signal);
  else if(scores.active())finish(bytes,"採点済み.pdf","採点済みの画像PDFです。配布先と採点内容を確認してください。",true);
  else finish(bytes,"書き込み.pdf","黒塗りはありません。共有前に内容を確認してください。",true);
});

window.addEventListener("pagehide",()=>{
  resetStampInput();
  $("stampDate").value="";
  base.width=base.height=canvas.width=canvas.height=0;
  $("caption").value=$("copyRange").value="";
  marks=histories=drag=selected=null;
  $("annotations").replaceChildren();
  batches=[];
  copies.update([[]],0,[]);
});
