import {$,check,choice,render,say} from "../tools/io.mjs";
import {draw,sameSheet} from "./core.mjs";
import {parsePages} from "../image/core.mjs";

function destinations(total) {
  const mode=choice("copyMode");
  if (mode==="range") {
    try {return parsePages($("copyRange").value,total);}
    catch(err){check(false,err.message);}
  }
  return Array.from({length:total},(_,i)=>i+1)
    .filter(no=>mode==="all" || no%2===(mode==="odd"?1:0));
}

export function copyControls({run,apply,undo}) {
  let masks=[],index,plan;
  function reset() {
    plan=null;
    $("copyPreview").hidden=true;
    release();
  }
  function release() {
    $("copyImages").querySelectorAll("canvas").forEach(el=>el.width=el.height=0);
    $("copyImages").replaceChildren();
  }
  function update(pages,current,batches) {
    reset();
    index=current;
    masks=pages[index].filter(m=>m.kind==="black");
    $("copyControls").hidden=!masks.length;
    $("adjustOptions").hidden=true;
    $("copyOptions").hidden=$("previewCopies").hidden=pages.length===1;
    $("maskList").replaceChildren(...masks.map((m,i)=>{
      const label=document.createElement("label");
      const input=document.createElement("input");
      input.type="radio";
      input.name="mask";
      input.value=String(i);
      input.checked=i===masks.length-1;
      label.append(input,"枠"+(i+1)+"（左"+Math.round(m.x*100)+"%、上"+Math.round(m.y*100)+"%）");
      return label;
    }));
    $("copyHistory").hidden=!batches.length;
    $("batches").replaceChildren(...batches.map(({batch,origin,count})=>{
      const button=document.createElement("button");
      button.textContent=origin+"ページ目から"+count+"枚への複製を取り消す";
      button.onclick=()=>undo(batch);
      return button;
    }));
  }
  $("copyControls").addEventListener("input",reset);
  $("copyRange").oninput=()=>document.querySelector('[name="copyMode"][value="range"]').checked=true;
  $("previewCopies").onclick=()=>run(async ({pdf,signal})=>{
    reset();
    const source=await pdf.getPage(index+1);
    const origin=source.getViewport({scale:1});
    source.cleanup();
    const excluded=[],targets=[],mask=masks[Number(choice("mask"))];
    for(const no of destinations(pdf.numPages)) {
      signal.throwIfAborted();
      if(no===index+1)continue;
      const page=await pdf.getPage(no);
      try {
        const view=page.getViewport({scale:1});
        if(!sameSheet(view,origin)) {excluded.push(no);continue;}
        targets.push(no);
      } finally {page.cleanup();}
    }
    signal.throwIfAborted();
    plan={targets,mask,excluded,position:0,seen:0};
    await preview(pdf,signal,0);
  });
  async function preview(pdf,signal,position) {
    release();
    const {targets,mask,excluded}=plan;
    const visible=targets.slice(position,position+8);
    for (const no of visible) {
      const page=await pdf.getPage(no);
      try {
        const view=page.getViewport({scale:1});
        const {canvas,ctx}=await render(page,240*72/Math.max(view.width,view.height),undefined,75000,signal);
        draw(ctx,[mask],view.width);
        ctx.strokeStyle="#2687ff";
        ctx.lineWidth=2;
        ctx.strokeRect(mask.x*canvas.width,mask.y*canvas.height,(mask.endX-mask.x)*canvas.width,(mask.endY-mask.y)*canvas.height);
        const item=document.createElement("figure"), caption=document.createElement("figcaption");
        caption.textContent=no+"ページ目";
        item.append(canvas,caption);
        $("copyImages").append(item);
      } finally {page.cleanup();}
    }
    signal.throwIfAborted();
    plan.position=position;
    plan.seen=Math.max(plan.seen,position+visible.length);
    $("copyInfo").textContent="対象 "+targets.length+"ページ（表示済み "+plan.seen+"）・ 元ページ "+(index+1)+" ・ サイズや向きで除外 "+(excluded.join("、")||"なし");
    $("copyPreview").hidden=false;
    $("beforeCopies").disabled=position===0;
    $("afterCopies").disabled=position+visible.length>=targets.length;
    $("applyCopies").disabled=!targets.length || plan.seen!==targets.length;
    say("複製先の位置を確かめてください。");
    $("copyInfo").scrollIntoView({block:"nearest"});
  }
  $("beforeCopies").onclick=()=>run(({pdf,signal})=>preview(pdf,signal,plan.position-8),true,false);
  $("afterCopies").onclick=()=>run(({pdf,signal})=>preview(pdf,signal,plan.position+8),true,false);
  $("applyCopies").onclick=()=>{if(plan?.targets.length && plan.seen===plan.targets.length)apply(plan.mask,plan.targets)};
  return {update,reset};
}
