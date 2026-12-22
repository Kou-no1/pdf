import {$,choice,say,check,render,setup} from "../tools/io.mjs";
import {openProof} from "../tools/review.mjs";
import {counts,slot} from "./core.mjs";
import {makePrint} from "./build.mjs";
import {decimalMB,parseTargetMB,modeTitle} from "./target.mjs";

let total, originalSize, view;
const limit=()=>parseTargetMB(choice("limit")==="custom" ? $("targetMB").value : choice("limit"));
function plan() {
  const count=counts[choice("layout")], target=choice("quality")==="target";
  $("start").disabled=!$("numbers").checked;
  $("targetOptions").hidden=!target;
  $("customRow").hidden=choice("limit")!=="custom";
  const fits=target && count===1 && !$("numbers").checked && originalSize<=limit();
  $("rebuildRow").hidden=!fits;
  $("plan").textContent="原稿 "+total+"ページ → 用紙 "+Math.ceil(total/count)+"枚（片面）"+
    (target ? " ・ 元 "+decimalMB(originalSize) : "")+
    (fits && !$("rebuild").checked ? "。元のPDFで収まります。元の内容や文書情報がそのまま残ります。" : "");
}

function disposeView() {
  if (view) {
    view.controller.abort();
    view.proof.loadingTask.destroy().catch(()=>{});
    view=null;
  }
  $("proof").hidden=true;
  $("proofView").replaceChildren();
  $("proofView").classList.remove("zoom");
  $("original").checked=$("enlarge").checked=false;
  $("download").textContent="PDFを保存";
}

const {run,clear}=setup("print",(pdf,file)=>{
  total=pdf.numPages;
  originalSize=file?.size;
  plan();
},{onClear:disposeView,sizeLabel:decimalMB});
$("work").addEventListener("input",plan);

// Render the exact saved bytes, or fill the same slots from the original.
// A reading action never invokes setup.run or invalidates the output.
async function drawSheet(v,no,before,signal) {
  const sheet=await v.proof.getPage(no);
  try {
    if (!before) return (await render(sheet,150,undefined,6000000,signal)).canvas;
    const {width:w,height:h}=sheet.getViewport({scale:1});
    const canvas=document.createElement("canvas");
    const {width,height}=v.size;
    canvas.width=width;
    canvas.height=height;
    const ctx=canvas.getContext("2d",{alpha:false});
    ctx.fillStyle="white";
    ctx.fillRect(0,0,width,height);
    const count=counts[v.layout];
    for(let i=0;i<count;i++) {
      signal.throwIfAborted();
      const pn=(no-1)*count+i+1;
      if(pn>v.pdf.numPages) break;
      const page=await v.pdf.getPage(pn);
      try {
        const {width:pw,height:ph}=page.getViewport({scale:1});
        const box=slot(v.layout,i,w,h,pw,ph,v.numbered);
        const src=await render(page,72*width/w*box.width/pw,undefined,6000000,signal);
        ctx.drawImage(src.canvas,box.x*width/w,(h-box.y-box.height)*height/h,
          box.width*width/w,box.height*height/h);
        src.canvas.width=src.canvas.height=0;
      } finally {page.cleanup();}
    }
    return canvas;
  } finally {sheet.cleanup();}
}

function present(v,canvas,no,before) {
  const viewport=$("proofView");
  const x=viewport.scrollLeft,y=viewport.scrollTop;
  viewport.replaceChildren(canvas);
  viewport.scrollTo(x,y);
  const first=(no-1)*counts[v.layout]+1, last=Math.min(no*counts[v.layout],v.pdf.numPages);
  $("position").textContent=(before?"元の原稿":"作成結果")+"　用紙 "+no+" / "+v.proof.numPages+
    "（原稿 "+first+(first===last?"":"〜"+last)+"ページ）";
  v.no=no;
  v.size={width:canvas.width,height:canvas.height};
  $("backSheet").disabled=no===1;
  $("nextSheet").disabled=no===v.proof.numPages;
  $("original").disabled=false;
}

async function browse(delta) {
  const v=view;
  if (!v) return;
  const no=v.no+delta, before=$("original").checked;
  $("backSheet").disabled=$("nextSheet").disabled=$("original").disabled=true;
  try {
    const canvas=await drawSheet(v,no,before,v.controller.signal);
    if (view===v) present(v,canvas,no,before);
  } catch {
    if (view===v) {
      clear();
      say("プレビューを表示できません。再作成してください。");
    }
  }
}
$("backSheet").onclick=()=>browse(-1);
$("nextSheet").onclick=()=>browse(1);
$("original").onchange=()=>browse(0);
$("enlarge").onchange=()=>$("proofView").classList.toggle("zoom",$("enlarge").checked);

$("make").onclick=()=>run(async ({file,pdf,signal,finish})=>{
  const layout=choice("layout"),quality=choice("quality"),targetBytes=limit();
  const numbered=$("numbers").checked,first=$("start").valueAsNumber;
  check(!numbered || $("start").checkValidity() && Number.isInteger(first),"開始番号は1〜9999の整数で指定してください。");
  check(quality!=="target" || targetBytes,"目標の容量は0.1〜50 MBの範囲で0.1ずつ指定してください。");
  const {data,mode,met,attempts}=await makePrint({file,pdf,signal,targetBytes,layout,numbered,first,
    quality,rebuild:$("rebuild").checked,onProgress:(mode,n,total)=>say(modeTitle[mode]+" 作成中 "+n+" / "+total)});
  const rate=Math.round((1-data.length/file.size)*100);
  const summary=Math.ceil(pdf.numPages/counts[layout])+"枚 ・ 元 "+decimalMB(file.size)+" → 結果 "+decimalMB(data.length)+
    (data.length>file.size ? "（元より大きくなりました）" : "（約"+rate+"%削減）");
  signal.throwIfAborted();
  if(quality!=="target") return finish(data,"印刷.pdf",summary);
  const proof=await openProof(data);
  try {
    signal.throwIfAborted();
    const v={proof,pdf,layout,numbered,controller:new AbortController()};
    const canvas=await drawSheet(v,1,false,signal);
    signal.throwIfAborted();
    finish(data,"印刷.pdf",summary);
    view=v;
    $("proof").hidden=false;
    $("verdict").className=met?"":"notice";
    $("verdict").textContent="目標 "+decimalMB(targetBytes)+" ・ "+modeTitle[mode]+"。"+
      (met?"目標以内です。":"目標を超えています。試した中で最小の結果です。")+
      (mode==="original"?"元の内容や文書情報がそのまま残ります。":mode==="none"?"画像圧縮はしていません。":"原稿を画像にしたため、本文の文字検索はできません。");
    $("attempts").replaceChildren(...attempts.map(({mode,bytes})=>{
      const p=document.createElement("p");
      p.textContent=modeTitle[mode]+"　"+(bytes===null?"出力上限超過":decimalMB(bytes)+"（"+bytes+" バイト）");
      return p;
    }));
    if (!met) $("download").textContent="目標を超えています。最小の結果を保存";
    present(v,canvas,1,false);
    $("verdict").tabIndex=-1;
    $("verdict").focus();
  } catch (error) {
    await proof.loadingTask.destroy().catch(()=>{});
    throw error;
  }
});
