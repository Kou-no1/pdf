"use strict";
(() => {
  const $=id=>document.getElementById(id);
  const core=globalThis.PDFMergeCore;
  const PDFDocument=globalThis.PDFLib&&globalThis.PDFLib.PDFDocument;
  const ui={choose:$("choose"),input:$("file-input"),drop:$("drop-zone"),list:$("file-list"),empty:$("empty"),hint:$("order-hint"),count:$("file-count"),sort:$("sort"),clear:$("clear"),files:$("total-files"),pages:$("total-pages"),size:$("total-size"),note:$("summary-note"),name:$("output-name"),preview:$("name-preview"),warning:$("size-warning"),merge:$("merge"),status:$("status"),progress:$("progress"),result:$("result"),info:$("result-info"),download:$("download"),reload:$("reload")};
  let entries=[],sequence=0,busy=false,result=null,draggedId=null;
  const available=Boolean(core&&PDFDocument);
  function say(message,kind=""){ui.status.textContent=message;ui.status.className="status"+(kind?" "+kind:"");}
  function progress(max,value){ui.progress.hidden=false;ui.progress.max=Math.max(1,max);ui.progress.value=value;}
  function revokeOutput(){
  ToolboxTransfer.invalidate();
    if(result){URL.revokeObjectURL(result.url);result=null;}
    ui.result.hidden=true;ui.download.removeAttribute("href");
  }
  function el(tag,className,text){
    const node=document.createElement(tag);
    if(className)node.className=className;
    if(text!==undefined)node.textContent=text;
    return node;
  }
  function action(label,accessible,entry,kind,disabled){
    const node=el("button","btn secondary small"+(kind==="remove"?" danger":""),label);
    node.type="button";node.disabled=disabled;node.dataset.id=entry.id;node.dataset.action=kind;
    node.setAttribute("aria-label",accessible+" "+entry.file.name);
    return node;
  }
  function render(){
    if(!available)return;
    const previous=document.activeElement;
    const focusId=previous&&previous.dataset&&previous.dataset.id;
    const focusAction=previous&&previous.dataset&&previous.dataset.action;
    const summary=core.summarize(entries);
    ui.count.textContent=summary.files+"件";
    ui.files.textContent=String(summary.files);
    ui.pages.textContent=String(summary.pages);
    ui.size.textContent=core.formatBytes(summary.bytes);
    ui.note.textContent=summary.pending?summary.pending+"件を確認中":summary.errors?summary.errors+"件のエラーがあります。該当ファイルを削除してください。":summary.files<2?"PDFを2件以上追加してください。":"すべてのPDFを確認済み";
    ui.warning.hidden=summary.bytes<100*1024*1024;
    ui.empty.hidden=entries.length!==0;ui.hint.hidden=entries.length===0;
    ui.choose.disabled=busy;ui.input.disabled=busy;
    ui.sort.disabled=busy||entries.length<2;ui.clear.disabled=busy||!entries.length;
    ui.name.disabled=busy;ui.merge.disabled=busy||!core.canMerge(entries);
    ui.preview.textContent=core.cleanOutputName(ui.name.value);
    ui.download.download=core.cleanOutputName(ui.name.value);
    ui.list.setAttribute("aria-busy",String(busy));
    const fragment=document.createDocumentFragment();
    entries.forEach((entry,index)=>{
      const row=el("li","file-row "+entry.state);row.dataset.id=entry.id;
      row.draggable=false;
      const number=el("span","index",String(index+1));number.setAttribute("aria-hidden","true");
      const detail=el("div","file-detail");
      const name=el("div","file-name",entry.file.name);
      const meta=el("div","file-meta");
      meta.append(el("span","",core.formatBytes(entry.file.size)));
      if(entry.state==="ready")meta.append(el("span","",entry.pages+"ページ"));
      const state=el("p","file-state",entry.state==="pending"?"確認中…":entry.state==="ready"?"✓ 読み込みOK":"エラー： "+entry.message);
      detail.append(name,meta,state);
      const controls=el("div","controls");
      const grip=el("span","grip","⠿");grip.setAttribute("aria-hidden","true");grip.draggable=!busy&&entries.length>1;grip.title="ドラッグで並べ替え（上下ボタンでも操作できます）";
      controls.append(grip,action("↑ 上へ","上へ移動",entry,"up",busy||index===0),action("↓ 下へ","下へ移動",entry,"down",busy||index===entries.length-1),action("削除","削除",entry,"remove",busy));
      row.append(number,detail,controls);fragment.append(row);
    });
    ui.list.replaceChildren(fragment);
    if(focusId&&focusAction&&!busy){
      const buttons=Array.from(ui.list.querySelectorAll("button"));
      const next=buttons.find(b=>b.dataset.id===focusId&&b.dataset.action===focusAction&&!b.disabled)||buttons.find(b=>b.dataset.id===focusId&&!b.disabled);
      if(next)next.focus({preventScroll:true});else ui.choose.focus({preventScroll:true});
    }
    ui.result.hidden=!result;
    if(result){ui.download.href=result.url;ui.info.textContent=result.pages+"ページ・"+core.formatBytes(result.size);}
  }
  function changed(message){revokeOutput();render();say(message);}
  async function addFiles(files){
    if(busy||!available||!files.length)return;
    revokeOutput();
    const batch=Array.from(files).map(file=>({id:String(++sequence),file,state:"pending",pages:0,message:""}));
    entries.push(...batch);busy=true;render();
    let accepted=0,errors=0;
    try{
      for(let i=0;i<batch.length;i++){
        const entry=batch[i];progress(batch.length,i);say("PDFを確認中（"+(i+1)+"/"+batch.length+"件）");
        try{entry.pages=await core.inspectFile(entry.file,PDFDocument);entry.state="ready";accepted++;}
        catch(error){entry.state="error";entry.message=core.errorMessage(error);errors++;}
        render();
      }
      say(accepted+"件を追加しました。"+(errors?" "+errors+"件は読み込めません。削除してから結合してください。":""),errors?"error":"");
    }finally{busy=false;ui.progress.hidden=true;render();}
  }
  function externalDrag(event){return event.dataTransfer&&Array.from(event.dataTransfer.types||[]).includes("Files");}
  ui.choose.addEventListener("click",()=>{if(!busy&&available)ui.input.click();});
  ui.input.addEventListener("change",()=>{const files=Array.from(ui.input.files||[]);ui.input.value="";void addFiles(files);});
  window.addEventListener("dragover",event=>{
    if(externalDrag(event)){event.preventDefault();event.dataTransfer.dropEffect=busy||!available?"none":"copy";if(!busy&&available)ui.drop.classList.add("dragover");}
  });
  window.addEventListener("drop",event=>{
    if(!externalDrag(event))return;
    event.preventDefault();ui.drop.classList.remove("dragover");void addFiles(Array.from(event.dataTransfer.files||[]));
  });
  window.addEventListener("dragleave",event=>{if(!event.relatedTarget)ui.drop.classList.remove("dragover");});
  ui.list.addEventListener("click",event=>{
    const button=event.target.closest("button[data-action]");if(!button||busy)return;
    const index=entries.findIndex(e=>e.id===button.dataset.id);if(index<0)return;
    if(button.dataset.action==="remove"){entries.splice(index,1);changed("PDFを一覧から削除しました。");return;}
    const offset=button.dataset.action==="up"?-1:1;
    entries=core.moveTo(entries,button.dataset.id,index+offset);changed("結合順を変更しました。");
  });
  ui.list.addEventListener("dragstart",event=>{
    const grip=event.target.closest(".grip");const row=grip&&grip.closest(".file-row");
    if(busy||!row||!grip.draggable||!event.dataTransfer){event.preventDefault();return;}
    draggedId=row.dataset.id;event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",draggedId);
  });
  function clearTargets(){ui.list.querySelectorAll(".drag-target").forEach(row=>row.classList.remove("drag-target"));}
  function markDragTarget(event){
    if(busy||!draggedId||externalDrag(event))return;
    const row=event.target.closest(".file-row");if(!row)return;
    event.preventDefault();event.dataTransfer.dropEffect="move";clearTargets();
    if(row.dataset.id!==draggedId)row.classList.add("drag-target");
  }
  ui.list.addEventListener("dragenter",markDragTarget);
  ui.list.addEventListener("dragover",markDragTarget);
  ui.list.addEventListener("drop",event=>{
    if(busy||!draggedId||externalDrag(event))return;
    const row=event.target.closest(".file-row");event.preventDefault();clearTargets();
    if(row&&row.dataset.id!==draggedId){entries=core.moveTo(entries,draggedId,entries.findIndex(e=>e.id===row.dataset.id));changed("結合順を変更しました。");}
    draggedId=null;
  });
  ui.list.addEventListener("dragend",()=>{draggedId=null;clearTargets();});
  ui.sort.addEventListener("click",()=>{
    if(busy)return;
    const collator=new Intl.Collator("ja",{numeric:true,sensitivity:"base"});
    entries=entries.slice().sort((a,b)=>collator.compare(a.file.name,b.file.name));changed("ファイル名順に並べ替えました。");
  });
  ui.clear.addEventListener("click",()=>{
    if(busy||!entries.length)return;
    if(!window.confirm("一覧のPDFをすべて削除しますか？ 元のファイルは削除されません。"))return;
    entries=[];changed("一覧を空にしました。");ui.choose.focus();
  });
  ui.name.addEventListener("input",()=>{ToolboxTransfer.invalidate();if(!available)return;const name=core.cleanOutputName(ui.name.value);ui.preview.textContent=name;ui.download.download=name;});
  ui.reload.addEventListener("click",()=>location.reload());
  ui.merge.addEventListener("click",async()=>{
    if(busy||!available||!core.canMerge(entries))return;
    revokeOutput();busy=true;const snapshot=entries.slice();render();progress(snapshot.length+1,0);
    try{
      const merged=await core.mergeFiles(snapshot,PDFDocument,info=>{
        progress(snapshot.length+1,info.index);
        if(info.stage==="copy")say("PDFを結合中（"+(info.index+1)+"/"+info.total+"件）");
        else say("結合したPDFを生成しています…");
      });
      const blob=new Blob([merged.bytes],{type:"application/pdf"});
      result={blob,url:URL.createObjectURL(blob),pages:merged.pages,size:blob.size};
      progress(snapshot.length+1,snapshot.length+1);say("結合できました。下の保存ボタンを押してください。","success");
    }catch(error){
      const entry=entries.find(e=>e.id===error.entryId);
      if(entry){if(error.cause&&/memory|allocation|array buffer/i.test(String(error.cause.message))){say("端末のメモリが不足している可能性があります。ファイル数や容量を減らし、再度お試しください。","error");}else{entry.state="error";entry.message=error.message;say(entry.file.name+"： "+error.message,"error");}}
      else say("結合に失敗しました。"+core.errorMessage(error),"error");
    }finally{busy=false;ui.progress.hidden=true;render();if(result)ui.download.focus({preventScroll:true});}
  });
  ui.download.addEventListener("click",()=>say("保存を開始しました。ブラウザーの保存先を確認してください。","success"));
  window.addEventListener("pagehide",event=>{if(!event.persisted)revokeOutput();});
  if(!available){ui.name.disabled=true;ui.reload.hidden=false;$("load-error").hidden=false;say("PDF処理ライブラリを読み込めませんでした。ネット接続を確認し、再読み込みしてください。","error");return;}
  ToolboxTransfer.receive("merge", addFiles);
  ToolboxTransfer.buttons("merge", () => result && [new File([result.blob],ui.download.download,{type:"application/pdf"})]);
  render();
})();
