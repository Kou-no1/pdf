import {$,check,encode,render,say,setup} from "../tools/io.mjs";
import {full,paper,label,total,inspect,place,region,cutPixels,paintField} from "./core.mjs";

const source=$("source"),output=$("paper"),coords=Object.keys(full());
const blankSheet=()=>({landscape:false,parts:[]});
let sheets=[],masks=[],pageIndex=0,sheetIndex=0,selected=-1,base,box,drag;
const sheet=()=>sheets[sheetIndex],part=()=>sheet().parts[selected];
const dimensions=()=>paper(sheet().landscape);
const drop=c=>{if(c)c.width=c.height=0;};
const dispose=s=>s.parts.forEach(p=>drop(p.thumb));
const describe=p=>p.kind==="crop"?"原稿"+(p.page+1)+"頁":label[p.kind]+"欄";
const range=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
function release() {
  sheets.forEach(dispose);
  sheets=[];masks=[];drag=null;
  drop(base);drop(source);drop(output);
}
window.addEventListener("pagehide",release);
async function show(pdf,index,signal) {
  const page=await pdf.getPage(index+1);
  try {
    const v=page.getViewport({scale:1});
    const view=await render(page,Math.min(180,72*999/Math.max(v.width,v.height)),undefined,1000000,signal);
    signal?.throwIfAborted();
    drop(base);
    base=view.canvas;
    pageIndex=index;
    $("position").textContent=(index+1)+" / "+pdf.numPages;
    $("prev").disabled=index===0;
    $("forward").disabled=index===pdf.numPages-1;
    select(full());
  } finally {page.cleanup();}
}

const {run,clear}=setup("worksheet",async pdf=>{
  release();
  masks=Array.from({length:pdf.numPages},()=>[]);
  sheets=[blankSheet()];sheetIndex=0;selected=-1;
  await show(pdf,0);
  refresh();
});
$("prev").onclick=()=>run(({pdf,signal})=>show(pdf,pageIndex-1,signal),false,false);
$("forward").onclick=()=>run(({pdf,signal})=>show(pdf,pageIndex+1,signal),false,false);

function select(next) {
  box=next;
  for (const key of coords) $(key).value=box[key];
  source.width=base.width;source.height=base.height;
  const ctx=source.getContext("2d",{alpha:false});
  ctx.drawImage(base,0,0);
  ctx.lineWidth=2;
  for(const mask of masks[pageIndex]) {
    const b=region(mask,base.width,base.height,true);
    ctx.fillStyle="white";
    ctx.fillRect(b.x,b.y,b.w,b.h);
    ctx.strokeStyle="#9e4300";
    ctx.strokeRect(b.x,b.y,b.w,b.h);
  }
  const b=region(box,base.width,base.height);
  const valid=b.w>=2&&b.h>=2;
  if(valid) {
    ctx.fillStyle="rgba(13,58,65,.3)";
    ctx.beginPath();ctx.rect(0,0,base.width,base.height);ctx.rect(b.x,b.y,b.w,b.h);
    ctx.fill("evenodd");
    ctx.strokeStyle="#006550";ctx.lineWidth=3;
    ctx.strokeRect(b.x,b.y,b.w,b.h);
  }
  const n=masks[pageIndex].length;
  $("masks").textContent="白消し "+n+"か所（茶色の枠は印刷されません）";
  $("undoErase").disabled=!n;
  $("cropIssue").textContent=valid?"":"選択範囲が小さすぎます。";
  $("erase").disabled=!valid;
  $("cut").disabled=!valid||total(sheets)>=30;
}
$("allArea").onclick=()=>select(full());
for (const key of coords) $(key).onchange=e=>{
  if(e.target.checkValidity()) select({...box,[key]:e.target.valueAsNumber});
  else select(box);
};
$("erase").onclick=()=>{
  clear();
  masks[pageIndex].push({...box});
  select(full());
};
$("undoErase").onclick=()=>{clear();masks[pageIndex].pop();select(box);};

function point(canvas,e) {
  const r=canvas.getBoundingClientRect();
  return {x:range((e.clientX-r.left)/r.width,0,1),y:range((e.clientY-r.top)/r.height,0,1)};
}
source.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  drag={id:e.pointerId,start:point(source,e)};
  source.setPointerCapture(e.pointerId);
};
source.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return;
  const a=drag.start,b=point(source,e);
  const percent=n=>Math.round(n*1000)/10;
  select({left:percent(Math.min(a.x,b.x)),top:percent(Math.min(a.y,b.y)),
          right:percent(Math.max(a.x,b.x)),bottom:percent(Math.max(a.y,b.y))});
};
source.onpointerup=e=>{source.onpointermove(e);drag=null;};
source.onpointercancel=source.onlostpointercapture=()=>{drag=null;};

function append(props) {
  if(total(sheets)>=30)return;
  clear();
  selected=sheet().parts.push(place(props,sheet()))-1;
  refresh();
  say("用紙"+(sheetIndex+1)+"に追加しました。配置を確認してください。");
  $("sheetNumber").scrollIntoView({block:"nearest"});
}
$("cut").onclick=()=>{
  const crop={kind:"crop",page:pageIndex,box:{...box},masks:masks[pageIndex].slice()};
  const thumb=cutPixels(base,crop);
  append({...crop,thumb,w:150,ratio:thumb.height/thumb.width});
};
for (const el of document.querySelectorAll("[data-field]")) el.onclick=()=>{
  const kind=el.dataset.field;
  append({kind,w:kind==="answer"?120:80,ratio:kind==="answer"?.25:.16});
};

function context(canvas,s,scale) {
  const {w,h}=paper(s.landscape);
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  const ctx=canvas.getContext("2d",{alpha:false});
  ctx.scale(canvas.width/w,canvas.height/h);
  ctx.fillStyle="white";ctx.fillRect(0,0,w,h);
  return ctx;
}
function preview() {
  const ctx=context(output,sheet(),3.2);
  const {w,h}=dimensions();
  sheet().parts.forEach(p=>{
    if (p.kind==="crop") ctx.drawImage(p.thumb,p.x,p.y,p.w,p.h);
    else paintField(ctx,p);
  });
  ctx.setLineDash([1,1]);ctx.lineWidth=.4;ctx.strokeStyle="#888";
  ctx.strokeRect(10,10,w-20,h-20);
  const p=part();
  if(p) {
    ctx.setLineDash([]);ctx.strokeStyle="#007e62";ctx.lineWidth=.9;
    ctx.strokeRect(p.x,p.y,p.w,p.h);
  }
  const {cuts,empty,cross}=inspect(sheets);
  const messages=[];
  if(cuts.length)messages.push("用紙"+cuts.join("、")+"の部品が余白を越えています。位置や幅を調整してください。");
  if(empty.length)messages.push("用紙"+empty.join("、")+"に部品を追加してください。");
  if(cross.length)messages.push("用紙"+cross.join("、")+"に部品の重なりがあります。");
  $("notice").hidden=!messages.length;
  $("notice").textContent=messages.join("");
  $("make").disabled=!!(cuts.length||empty.length);
}

function refresh() {
  const p=part();
  $("sheetNumber").textContent=(sheetIndex+1)+" / "+sheets.length+"枚";
  $("backSheet").disabled=!sheetIndex;
  $("nextSheet").disabled=sheetIndex===sheets.length-1;
  $("newSheet").disabled=sheets.length===10;
  $("removeSheet").disabled=sheets.length===1;
  $("count").textContent="合計 "+total(sheets)+" / 30部品";
  document.querySelector('[value="'+(sheet().landscape?"landscape":"portrait")+'"]').checked=true;
  $("parts").replaceChildren(...sheet().parts.map((item,i)=>{
    const b=document.createElement("button");
    b.textContent=(i+1)+" "+describe(item);
    b.setAttribute("aria-pressed",String(i===selected));
    b.onclick=()=>{selected=i;refresh();$("x").focus();};
    return b;
  }));
  $("move").hidden=!p;
  if(p) {
    $("x").value=p.x;$("y").value=p.y;$("width").value=p.w;
    $("height").textContent="高さ "+p.h.toFixed(1)+"mm（縦横比固定）";
  }
  const b=region(box,base.width,base.height);
  $("cut").disabled=total(sheets)>=30||b.w<2||b.h<2;
  for(const el of document.querySelectorAll("[data-field]"))el.disabled=total(sheets)>=30;
  preview();
}
function go(i) {sheetIndex=i;selected=-1;refresh();}
$("backSheet").onclick=()=>go(sheetIndex-1);
$("nextSheet").onclick=()=>go(sheetIndex+1);
$("newSheet").onclick=()=>{clear();sheets.push(blankSheet());go(sheets.length-1);};
$("removeSheet").onclick=()=>{
  if(sheet().parts.length&&!confirm("この用紙と配置した部品を削除しますか？"))return;
  clear();dispose(sheet());sheets.splice(sheetIndex,1);
  go(Math.min(sheetIndex,sheets.length-1));
};
$("delete").onclick=()=>{clear();drop(part().thumb);sheet().parts.splice(selected,1);selected=-1;refresh();};
for(const el of document.querySelectorAll('[name="paper"]')) el.onchange=()=>{
  clear();sheet().landscape=el.value==="landscape";refresh();
};
function move(x,y,w) {
  clear();
  const p=part();
  p.x=range(x,0,297);p.y=range(y,0,297);p.w=w;p.h=w*p.ratio;
  refresh();
}
for (const key of ["x","y","width"]) $(key).onchange=e=>{
  if(!e.target.checkValidity())return refresh();
  move($("x").valueAsNumber,$("y").valueAsNumber,$("width").valueAsNumber);
};
for(const el of document.querySelectorAll("[data-dx],[data-dy]")) el.onclick=()=>{
  const p=part();
  move(p.x+Number(el.dataset.dx||0),p.y+Number(el.dataset.dy||0),p.w);
};
output.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  const pt=point(output,e),dim=dimensions(),x=pt.x*dim.w,y=pt.y*dim.h;
  selected=sheet().parts.findLastIndex(p=>x>=p.x&&x<=p.x+p.w&&y>=p.y&&y<=p.y+p.h);
  if (part()) {
    drag={id:e.pointerId,x:x-part().x,y:y-part().y};
    output.setPointerCapture(e.pointerId);
  }
  refresh();
};
output.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return;
  const pt=point(output,e),dim=dimensions();
  const snap=v=>5*Math.round(v/5);
  move(snap(pt.x*dim.w-drag.x),snap(pt.y*dim.h-drag.y),part().w);
};
output.onlostpointercapture=output.onpointercancel=output.onpointerup=()=>{drag=null;};

$("make").onclick=()=>{
  const {cuts,empty,cross}=inspect(sheets);
  if(cuts.length||empty.length)return;
  if(cross.length&&!confirm("用紙"+cross.join("、")+"に重なりがあります。隠れる部分を確認しましたか？"))return;
  run(async({pdf,signal,finish})=>{
    const out=await PDFLib.PDFDocument.create();
    let bytes=0;
    for(const [i,s] of sheets.entries()) {
      signal.throwIfAborted();
      say("作成中 "+(i+1)+" / "+sheets.length+"枚");
      const target=document.createElement("canvas");
      try {
        const ctx=context(target,s,180/25.4);
        for (const p of s.parts) {
          signal.throwIfAborted();
          if(p.kind!=="crop"){paintField(ctx,p);continue;}
          const page=await pdf.getPage(p.page+1),src=document.createElement("canvas");
          let cut;
          try {
            await render(page,180,src,6000000,signal);
            cut=cutPixels(src,p);
            ctx.drawImage(cut,p.x,p.y,p.w,p.h);
          } finally {page.cleanup();drop(src);drop(cut);}
        }
        const png=await encode(target,"image/png");
        signal.throwIfAborted();
        bytes+=png.length;
        check(bytes<=100*1024**2,"画像計100 MiBを超えました。用紙を減らしてください。");
        const image=await out.embedPng(png);
        const {w,h}=paper(s.landscape);
        const width=w*72/25.4,height=h*72/25.4;
        out.addPage([width,height]).drawImage(image,{x:0,y:0,width,height});
        await image.embed();
      } finally {drop(target);}
    }
    signal.throwIfAborted();
    const data=await out.save();
    signal.throwIfAborted();
    finish(data,"プリント.pdf","A4 "+sheets.length+"枚です。配布前にすべての用紙を確認してください。",true);
  });
};
