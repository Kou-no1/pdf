import {$,say,openPdf,encode} from "../tools/io.mjs";
import {createJob} from "../tools/job.mjs";
import {align,insertGap,frame,diffRows,describe} from "./core.mjs";

const jobs=createJob(), sides=["old","new"], canvases=sides.map(k=>$(k+"Canvas"));
const panes=canvases.map(el=>el.parentElement);
const documents=[null,null],sizes=[0,0];
let pairs=[],history=[],reports=[],current=0,busy=false,threshold=32;
let showMarks=true,view=-1;

function clearLink() {
  if ($("download").hasAttribute("href")) URL.revokeObjectURL($("download").href);
  $("download").removeAttribute("href");
  $("download").hidden=true;
}
function release() {
  for (const c of canvases) c.width=c.height=0;
}
function invalidate() {
  clearLink();
  release();
  reports=[];
  $("review").hidden=true;
  $("consent").checked=false;
  $("save").disabled=true;
}
function remove(i) {
  documents[i]?.destroy().catch(()=>{});
  documents[i]=null;
  sizes[i]=0;
  pairs=[];
  history=[];
  $(sides[i]+"Label").textContent="または"+(i?"新版":"旧版")+"をここにドロップ";
  $("make").disabled=true;
}
function reset() {
  jobs.dispose();
  invalidate();
  remove(0);
  remove(1);
  $("threshold").value="32";
  $("zoom").checked=false;
  $("viewer").classList.remove("zoom");
  say("旧版と新版のPDFを選択してください。");
}
window.addEventListener("pagehide",reset);
$("clear").onclick=reset;

async function run(task) {
  if (busy) return;
  const job=jobs.begin();
  busy=$("controls").inert=true;
  $("cancel").hidden=false;
  let focus;
  try {
    focus=await task(job);
    jobs.assertCurrent(job);
  } catch(e) {
    invalidate();
    say(job.signal.aborted?"処理を中止しました。":e.name==="UserError"||e instanceof RangeError?
      e.message:"処理できませんでした。PDFの破損・保護・ページ数や通信を確認してください。");
    focus="status";
  } finally {
    $("cancel").hidden=true;
    busy=$("controls").inert=false;
    if (focus) $(focus).focus();
  }
}
$("cancel").onclick=()=>{ jobs.invalidate(); say("処理を中止しています…"); };

function load(i,files) {
  return run(async job=>{
    invalidate();
    remove(i);
    const file=files[0];
    if (files.length!==1 || !file.size || file.size+sizes[1-i]>50*1024**2)
      throw new RangeError("旧版と新版を各1件、合計50 MiB以内で指定してください。");
    say("原稿を開いています…");
    const pdf=await openPdf(file,{pages:50},job.signal);
    if (job.signal.aborted) await pdf.destroy();
    jobs.assertCurrent(job);
    documents[i]=pdf;
    sizes[i]=file.size;
    $(sides[i]+"Label").textContent=file.name+" ・ "+pdf.numPages+"ページ";
    if (documents.every(Boolean)) {
      pairs=align(documents[0].numPages,documents[1].numPages);
      $("make").disabled=false;
      say("全ページを比較できます。");
    } else say((i?"旧版":"新版")+"を選択してください。");
  });
}
sides.forEach((side,i)=>{
  const file=$(side+"File"), button=$(i?"chooseNew":"choose");
  button.disabled=false;
  button.onclick=()=>file.click();
  file.onchange=()=>{
    const files=Array.from(file.files);
    file.value="";
    if (files.length) load(i,files);
  };
  $(side+"Drop").ondrop=e=>{e.preventDefault();load(i,Array.from(e.dataTransfer.files));};
});
window.ondragover=window.ondrop=e=>e.preventDefault();
$("threshold").oninput=()=>{invalidate();say("設定を変更しました。もう一度比較してください。");};

// Keep two full-size canvases and a compact bitmap of changed 20px tiles.
// Read the pixels in bands to avoid two extra full-size RGBA buffers.
async function draw(pair,job,mark) {
  const pages=[];
  try {
    for (const [i,no] of pair.entries()) {
      pages.push(no?await documents[i].getPage(no):null);
      jobs.assertCurrent(job);
    }
    const bounds=frame(pages.map(p=>p?.getViewport({scale:1})));
    const {width,height,scale,sizeDiff}=bounds;
    const contexts=[];
    for (const [i,page] of pages.entries()) {
      const canvas=canvases[i];
      canvas.width=width;
      canvas.height=height;
      const ctx=canvas.getContext("2d",{alpha:false,willReadFrequently:true});
      contexts.push(ctx);
      ctx.fillStyle="white";
      ctx.fillRect(0,0,width,height);
      if (!page) continue;
      const drawing=page.render({canvasContext:ctx,viewport:page.getViewport({scale}),background:"white"});
      const stop=()=>drawing.cancel();
      job.signal.addEventListener("abort",stop,{once:true});
      try { await drawing.promise; }
      finally { job.signal.removeEventListener("abort",stop); }
      jobs.assertCurrent(job);
    }
    let count=0;
    const cols=Math.ceil(width/20);
    const tiles=new Uint8Array(cols*Math.ceil(height/20));
    for (let y=0;y<height;y+=100) {
      const [a,b]=contexts.map(ctx=>ctx.getImageData(0,y,width,Math.min(100,height-y)).data);
      count+=diffRows(a,b,width,y,threshold,tiles);
      if (y%800===700) {
        await new Promise(resolve=>setTimeout(resolve,0));
        jobs.assertCurrent(job);
      }
    }
    if (mark) {
      const ctx=contexts[pair[1]?1:0];
      ctx.strokeStyle="#ca203c";
      ctx.lineWidth=2;
      for (let n=0;n<tiles.length;n++) {
        if (!tiles[n]) continue;
        const x=(n%cols)*20, y=Math.floor(n/cols)*20;
        ctx.strokeRect(x+1,y+1,18,18);
        ctx.beginPath();
        ctx.moveTo(x+1,y+19);
        ctx.lineTo(x+19,y+1);
        ctx.stroke();
      }
    }
    return {count,sizeDiff,dpi:bounds.dpi,changed:!!count || sizeDiff || pair.includes(null)};
  } finally {
    for (const page of pages) page?.cleanup();
  }
}

function switchView(mode) {
  view=mode;
  $("viewer").classList.toggle("single",mode>=0);
  $("oldPane").hidden=mode===1;
  $("newPane").hidden=mode===0;
  $("flip").textContent=mode===0?"新版だけ表示":"旧版だけ表示";
  $("both").disabled=mode===-1;
}
$("flip").onclick=()=>{
  const source=panes[view===1?1:0];
  const {scrollTop,scrollLeft}=source;
  switchView(view===0?1:0);
  panes[view].scrollTo(scrollLeft,scrollTop);
};
$("both").onclick=()=>{
  const {scrollTop,scrollLeft}=panes[view];
  switchView(-1);
  panes.forEach(el=>el.scrollTo(scrollLeft,scrollTop));
};
$("zoom").onchange=()=>$("viewer").classList.toggle("zoom",$("zoom").checked);
panes.forEach((el,i)=>{
  el.onscroll=()=>{
    if (view===-1) panes[1-i].scrollTo(el.scrollLeft,el.scrollTop);
  };
});

async function show(index,job,begin=false) {
  say("比較結果を表示しています…");
  const pair=pairs[index];
  const info=await draw(pair,job,showMarks);
  jobs.assertCurrent(job);
  current=index;
  $("review").hidden=false;
  $("position").textContent=(index+1)+" / "+pairs.length+"組";
  $("details").textContent=describe(pair,info)+" ・ "+info.dpi+" dpi";
  $("prev").disabled=!index;
  $("nextPage").disabled=index===pairs.length-1;
  $("nextChange").disabled=!reports.some((d,i)=>d.changed && i!==index);
  $("undo").disabled=!history.length;
  $("toggle").textContent=showMarks?"枠と斜線を隠す":"枠と斜線を表示";
  $("toggle").setAttribute("aria-pressed",String(showMarks));
  sides.forEach((side,i)=>{
    $(side+"Page").textContent=(i?"新版":"旧版")+" ・ "+(pair[i]?pair[i]+"ページ":"空白");
    $(side+"Gap").disabled=pair.includes(null);
  });
  if (begin) switchView(-1);
  panes.forEach(el=>el.scrollTo(0,0));
  say("比較が完了しました。");
  return begin?"summary":null;
}

function compare(index=0) {
  return run(async job=>{
    invalidate();
    if (!$("threshold").checkValidity()) throw new RangeError("しきい値は0〜255の整数で指定してください。");
    threshold=$("threshold").valueAsNumber;
    for (const [i,pair] of pairs.entries()) {
      say("比較中 "+(i+1)+" / "+pairs.length+"組");
      const report=await draw(pair,job,false);
      jobs.assertCurrent(job);
      reports.push(report);
    }
    const changes=reports.filter(d=>d.changed).length;
    $("summary").textContent="全"+pairs.length+"組 ・ 変更あり "+changes+"組";
    $("export").hidden=!changes;
    showMarks=true;
    return show(index,job,true);
  });
}
$("make").onclick=()=>compare();
$("prev").onclick=()=>run(job=>show(current-1,job));
$("nextPage").onclick=()=>run(job=>show(current+1,job));
$("nextChange").onclick=()=>{
  let next=current;
  do { next=(next+1)%pairs.length; } while (next!==current && !reports[next].changed);
  return run(job=>show(next,job));
};
$("toggle").onclick=()=>run(job=>{showMarks=!showMarks;return show(current,job);});
sides.forEach((k,i)=>{
  $(k+"Gap").onclick=()=>{
    history.push({pairs,current});
    pairs=insertGap(pairs,current,i);
    compare(current);
  };
});
$("undo").onclick=()=>{
  const previous=history.pop();
  pairs=previous.pairs;
  compare(previous.current);
};
$("consent").oninput=()=>{
  clearLink();
  $("save").disabled=!$("consent").checked;
};

$("save").onclick=()=>run(async job=>{
  clearLink();
  if (!$("consent").checked) throw new RangeError("旧版と新版の両方を含むことを確認してください。");
  // Re-render the affected pairs. Do not copy the original PDFs or their metadata.
  $("review").hidden=true;
  const out=await window.PDFLib.PDFDocument.create();
  const font=await out.embedFont(window.PDFLib.StandardFonts.Helvetica);
  let total=0;
  for (const [i,pair] of pairs.entries()) {
    if (!reports[i].changed) continue;
    say("比較PDFを作成中 "+(i+1)+" / "+pairs.length+"組");
    const info=await draw(pair,job,true);
    jobs.assertCurrent(job);
    const page=out.addPage([842,595]);
    const ratio=Math.min(392/canvases[0].width,530/canvases[0].height);
    for (const [side,no] of pair.entries()) {
      const x=side?436:14;
      page.drawText((side?"NEW":"OLD")+"  "+(no||"-")+(info.sizeDiff?"   (size changed)":""),
        {x,y:564,font,size:12});
      if (!no) continue;
      const c=canvases[side];
      const bytes=await encode(c,"image/jpeg",.95);
      jobs.assertCurrent(job);
      total+=bytes.length;
      if (total>100*1024**2) throw new RangeError("画像が100 MiBを超えました。原稿を分割してください。");
      const image=await out.embedJpg(bytes);
      page.drawImage(image,{x,y:545-c.height*ratio,width:c.width*ratio,height:c.height*ratio});
      await image.embed();
    }
  }
  const data=await out.save();
  jobs.assertCurrent(job);
  if (data.length>150*1024**2) throw new RangeError("出力が150 MiBを超えました。原稿を分割してください。");
  await show(current,job);
  jobs.assertCurrent(job);
  $("download").href=URL.createObjectURL(new Blob([data],{type:"application/pdf"}));
  $("download").hidden=false;
  say("比較PDFを作成しました。");
  return "download";
});
