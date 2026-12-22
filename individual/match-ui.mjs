import {$,choice,say,render,encode} from "../tools/io.mjs";
import {pixelRect,normalizeBox} from "../tools/geometry.mjs";
import {parseTsv,fromTextItems} from "../tools/layout.mjs";
import {startOCR} from "../docx/ocr.mjs";
import {samePaper,insideField,readings,compare,agrees,nextBatch} from "./match.mjs";
import {ensure} from "./plan.mjs";

function crop(canvas,box) {
  const {x,y,w,h}=pixelRect(box,canvas.width,canvas.height);
  const field=document.createElement("canvas");
  field.width=w;
  field.height=h;
  field.getContext("2d").drawImage(canvas,x,y,w,h,0,0,w,h);
  return field;
}
async function examine(page,template,boxes,person,people,recognize,signal) {
  const view=page.getViewport({scale:1});
  if (!samePaper(view,template)) return {status:"用紙違い・未検査"};
  const spans=fromTextItems(await page.getTextContent(),view,page.pageNumber);
  const sheet=document.createElement("canvas");
  try {
    await render(page,180,sheet,6000000,signal);
    const fields={};
    for (const [key,box] of Object.entries(boxes)) {
      const field=crop(sheet,box);
      try {
        const jpeg=await encode(field,"image/jpeg",.96);
        signal.throwIfAborted();
        const tsv=await recognize(jpeg,"layout");
        signal.throwIfAborted();
        const words=parseTsv(tsv,{width:field.width,height:field.height,page:page.pageNumber});
        fields[key]={ocr:readings(words),text:readings(insideField(spans,box))};
      } finally { field.width=field.height=0; }
    }
    return {fields,status:compare(person,fields,people)};
  } finally { sheet.width=sheet.height=0; }
}

const inputs=["x","y","w","h"].map(k=>$("field-"+k));
const keys=()=> $("matchName").checked?["id","name"]:["id"];
const fieldName=key=>key==="id"?"番号":"氏名";
const activeKey=()=>choice("field");
function valid(b) {
  return b && [b.x,b.y,b.w,b.h].every(Number.isFinite) && b.x>=0 && b.y>=0 &&
    b.w>=.001 && b.h>=.001 && b.x+b.w<=1.000001 && b.y+b.h<=1.000001 && b.w*b.h<=.25;
}
function clearCanvas(id) {
  for(const c of $(id).querySelectorAll("canvas")) c.width=c.height=0;
  $(id).replaceChildren();
}
function showText(record) {
  const lines=[record.status];
  for (const [key,field] of Object.entries(record.fields??{})) {
    lines.push(fieldName(key)+"　画像「"+(field.ocr.value||"空欄")+"」／ 文字層「"+(field.text.value||"なし")+"」");
  }
  return lines.join("\n");
}
export function installMatcher({run,invalidate,getPlan,getPdf,enableMake}) {
  const canvas=$("matchSheet"), source=document.createElement("canvas");
  let active=false,template,boxes={},results=[],drag;
  const done=()=>!active || (!!template && results.length>0 && results.every(Boolean));
  function summary() {
    const pending=results.filter(r=>!r).length;
    $("matchInfo").textContent="対象 "+results.length+"人 ／ 未処理 "+pending+"人";
    $("matchRun").textContent=pending?"次の"+Math.min(10,pending)+"人を照合":"先頭から照合し直す";
    $("matchRun").disabled=!template || keys().some(k=>!valid(boxes[k]));
    $("manualRest").hidden=!pending;
    $("manualRest").disabled=$("matchRun").disabled;
    $("matchList").replaceChildren();
    results.forEach((result,i)=>{
      const person=getPlan().people[i];
      const line=document.createElement("p");
      line.textContent=person.id+"番 ・ 原稿"+person.pages[0]+"ページ ｜ "+(result?showText(result):"未検査");
      if (result?.status==="不一致") line.className="danger";
      $("matchList").append(line);
    });
    enableMake();
  }
  function draw(extra) {
    const ctx=canvas.getContext("2d");
    ctx.drawImage(source,0,0);
    for (const key of keys()) {
      const box=extra && key===activeKey()?extra:boxes[key];
      if (!box || !Object.values(box).every(Number.isFinite)) continue;
      const {x,y,w,h}=pixelRect(box,canvas.width,canvas.height);
      ctx.strokeStyle=key==="id"?"#aa130b":"#0055bf";
      ctx.lineWidth=4;
      ctx.strokeRect(x,y,w,h);
      ctx.fillStyle=ctx.strokeStyle;
      ctx.font="bold 22px sans-serif";
      ctx.fillText(fieldName(key),x,y>25?y-5:y+26);
    }
  }
  function clearDecision() {
    $("decision").hidden=true;
    $("idCorrect").value=$("nameCorrect").value="";
    $("verdict").textContent="";
    clearCanvas("snips");
  }
  function reset() {
    active=false;
    results=[];
    boxes={};
    template=drag=null;
    canvas.width=canvas.height=source.width=source.height=0;
    $("matchEditor").hidden=true;
    $("matchStart").hidden=false;
    $("matchName").checked=$("fieldName").checked=false;
    $("fieldId").checked=true;
    $("matchList").replaceChildren();
    $("matchInfo").textContent="";
    inputs.forEach(el=>el.value="");
    clearDecision();
  }
  function restart() {
    invalidate();
    results=Array(getPlan().people.length).fill(null);
    summary();
    draw();
  }
  function fill() {
    const box=boxes[activeKey()];
    inputs.forEach((el,i)=>el.value=box?String(Math.round(box[["x","y","w","h"][i]]*1000)/10):"");
  }
  $("matchStart").onclick=()=>run(async ({signal})=>{
    invalidate();
    const people=getPlan().people;
    const page=await getPdf().getPage(people[0].pages[0]);
    try {
      await render(page,120,source,1500000,signal);
      signal.throwIfAborted();
      template=page.getViewport({scale:1});
      canvas.width=source.width;
      canvas.height=source.height;
      $("matchName").disabled=people.some(p=>!p.name);
      $("fieldName").disabled=true;
      active=true;
      $("matchEditor").hidden=false;
      $("matchStart").hidden=true;
      restart();
      say("先頭ページの番号欄を枠で囲んでください。");
      return "fieldHeading";
    } finally { page.cleanup(); }
  });
  $("matchName").oninput=()=>{
    $("fieldName").disabled=!$("matchName").checked;
    $("fieldId").checked=true;
    delete boxes.name;
    fill();
    restart();
  };
  $("fieldId").oninput=$("fieldName").oninput=fill;
  for (const el of inputs) el.oninput=()=>{
    const [x,y,w,h]=inputs.map(e=>e.valueAsNumber/100);
    boxes[activeKey()]={x,y,w,h};
    restart();
  };
  function point(e) {
    const r=canvas.getBoundingClientRect();
    return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];
  }
  canvas.onpointerdown=e=>{
    if (drag || !e.isPrimary || e.button!==0) return;
    drag={id:e.pointerId,start:point(e)};
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove=e=>{
    if (drag?.id===e.pointerId) draw(normalizeBox(...drag.start,...point(e)));
  };
  canvas.onpointerup=e=>{
    if (drag?.id!==e.pointerId) return;
    const box=normalizeBox(...drag.start,...point(e));
    drag=null;
    if (box) {
      boxes[activeKey()]=box;
      fill();
      restart();
    } else draw();
  };
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if (drag?.id===e.pointerId) { drag=null; draw(); }
  };
  $("manualRest").onclick=()=>{
    invalidate();
    results=results.map(r=>r??{status:"未検査・目視"});
    summary();
  };
  $("matchRun").onclick=()=>run(async ({signal})=>{
    invalidate();
    if (!nextBatch(results).length) restart();
    const group=nextBatch(results);
    const people=getPlan().people;
    const areas=Object.fromEntries(keys().map(k=>[k,boxes[k]]));
    ensure(Object.values(areas).every(valid),"番号・氏名の欄をそれぞれ小さく指定してください。");
    const controller=new AbortController();
    const stop=()=>controller.abort();
    signal.addEventListener("abort",stop,{once:true});
    let current=group[0];
    try {
      say("照合用の辞書を準備中…");
      const recognize=await startOCR(controller.signal,false);
      for (const i of group) {
        current=i;
        signal.throwIfAborted();
        say("先頭ページの照合中 "+(i+1)+" / "+people.length+"人");
        const page=await getPdf().getPage(people[i].pages[0]);
        try {
          const result=await examine(page,template,areas,people[i],people,recognize,controller.signal);
          signal.throwIfAborted();
          results[i]=result;
        } finally { page.cleanup(); }
      }
    } catch {
      if (signal.aborted) throw new DOMException("","AbortError");
      results[current]={status:"読取失敗"};
    } finally {
      stop();
      signal.removeEventListener("abort",stop);
      if (active) summary();
    }
    say(done()?"照合が終了しました。全員の個票を確認してください。":"続きの照合、または残りの目視確認を選択してください。");
    return "matchInfo";
  });
  function review(index) {
    clearDecision();
    if (!active) return;
    const result=results[index];
    $("verdict").textContent=showText(result);
    $("decision").hidden=result.status==="一致候補";
    if (!$("decision").hidden) {
      $("nameRow").hidden=!$("matchName").checked;
      if (result.fields) {
        const sheet=document.querySelector("#proof canvas");
        for (const key of keys()) {
          const snippet=crop(sheet,boxes[key]);
          snippet.setAttribute("aria-label",fieldName(key)+"欄");
          $("snips").append(snippet);
        }
      }
    }
  }
  function canConfirm(index) {
    return !active || results[index]?.status==="一致候補" ||
      agrees(getPlan().people[index],$("idCorrect").value,$("nameCorrect").value,$("matchName").checked);
  }
  $("idCorrect").oninput=$("nameCorrect").oninput=()=>{
    const index=results.findIndex(r=>!r?.accepted);
    if (index>=0) $("confirm").disabled=!canConfirm(index);
  };
  return {reset,done,review,canConfirm,clearDecision,
    accept(index) { if (active) results[index].accepted=true; },
    forget() { for (const r of results) if(r) delete r.accepted; },
    approved:()=>done() && (!active || results.every(r=>r.accepted))};
}
