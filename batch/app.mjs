import {$,choice,say,openPdf} from "../tools/io.mjs";
import {createJob} from "../tools/job.mjs";
import {zipEngine} from "../engines.mjs";
import {decimalMB,modeTitle,parseTargetMB} from "../print/target.mjs";
import {makePrint} from "../print/build.mjs";
import {BatchError,MiB,requireBatch,validateBudget,validateFiles,validatePages,targets,verify,outputNames} from "./core.mjs";

const labels={wait:"待機",processing:"処理中",success:"成功",over:"目標未達",fail:"失敗",stop:"中止"};
const jobs=createJob();
let rows=[],busy=false;

function focus(id) {
  $(id).focus({preventScroll:true});
  $(id).scrollIntoView({block:"nearest"});
}
function revoke() {
  if ($("download").hasAttribute("href")) URL.revokeObjectURL($("download").href);
  $("download").removeAttribute("href");
  $("download").hidden=true;
  $("zip").hidden=false;
}
function clear(state="wait") {
  revoke();
  $("summary").hidden=$("retry").hidden=true;
  $("ack").checked=false;
  $("stats").textContent=$("omitted").textContent="";
  for (const r of rows) Object.assign(r,{state,data:null,info:"",pages:0,approved:false});
}
function reset() {
  jobs.dispose();
  clear();
  rows=[];
  $("queue").replaceChildren();
  $("work").hidden=true;
  $("original").checked=false;
  $("total").textContent="";
  say("PDFを選択してください。");
}
function status(r) {
  r.status.textContent=labels[r.state]+(r.info?" ・ "+r.info:"");
  r.status.className="outcome"+(["over","fail"].includes(r.state)?" attention":"");
}
function draw() {
  const names=outputNames(rows.map(r=>r.file),$("original").checked);
  $("total").textContent=rows.length+"件 ／ 合計 "+decimalMB(rows.reduce((n,r)=>n+r.file.size,0));
  $("queue").replaceChildren();
  rows.forEach((r,i)=>{
    r.name=names[i];
    const li=document.createElement("li"), heading=document.createElement("div"), tools=document.createElement("div");
    tools.className="row";
    for(const [cls,text] of [["input",r.file.name+"（"+decimalMB(r.file.size)+"）"],["entry","保存名　"+r.name]]) {
      const p=document.createElement("p");
      p.className=cls;
      p.textContent=text;
      heading.append(p);
    }
    r.status=document.createElement("p");
    status(r);
    heading.append(r.status);
    for (const [label,offset] of [["上へ",-1],["下へ",1]]) {
      const button=document.createElement("button"),other=i+offset;
      button.disabled=!rows[other];
      button.textContent=label;
      button.setAttribute("aria-label",(i+1)+"件目を"+label);
      button.onclick=()=>{
        if (busy) return;
        [rows[i],rows[other]]=[rows[other],rows[i]];
        setup();
        $("queue").children[other].querySelector("button:not(:disabled)")?.focus();
      };
      tools.append(button);
    }
    li.append(heading,tools);
    if (r.state==="over") {
      const opt=document.createElement("label"), box=document.createElement("input");
      opt.className="option";
      box.type="checkbox";
      box.checked=r.approved;
      box.autocomplete="off";
      box.oninput=()=>{
        r.approved=box.checked;
        $("ack").checked=false;
        summarize();
      };
      opt.append(box,"このファイルは目標を超えたままZIPに含める");
      li.append(opt);
    }
    $("queue").append(li);
  });
}
function setup() {
  clear();
  draw();
  $("compression").hidden=choice("operation")!=="compress";
  $("rotation").hidden=choice("operation")!=="rotate";
  say("順序と保存名を確認してください。");
}
function load(files) {
  if (busy || !files.length) return;
  reset();
  try { validateFiles(files); }
  catch (e) { say(e.message); focus("status"); return; }
  rows=files.map(file=>({file}));
  $("work").hidden=false;
  setup();
  focus("settings");
}
function summarize() {
  revoke();
  const {include,exclude}=targets(rows);
  $("stats").textContent="保存対象 "+include.length+" / "+rows.length+"件（目標未達を承認 "+include.filter(r=>r.state==="over").length+"件）";
  $("omitted").textContent="除外 "+exclude.length+"件　"+exclude.map(r=>r.name+"（"+labels[r.state]+"）").join("、");
  $("summary").hidden=false;
  $("partial").hidden=!exclude.length || !include.length;
  $("retry").hidden=!rows.some(r=>r.state==="fail");
  $("zip").disabled=!include.length || (!!exclude.length && !$("ack").checked);
}
async function processOne(r,action,limit,job) {
  const {signal}=job, file=r.file;
  const signature=await file.slice(0,5).text();
  jobs.assertCurrent(job);
  if (signature!=="%PDF-") throw Error();
  const pdf=await openPdf(file,{pages:50,bytes:50*MiB},signal);
  try {
    jobs.assertCurrent(job);
    r.pages=pdf.numPages;
    validatePages(rows);
    if (action==="compress") {
      const result=await makePrint({file,pdf,signal,targetBytes:limit});
      return {data:result.data,info:modeTitle[result.mode],state:result.met?"success":"over"};
    }
    let data=new Uint8Array(await file.arrayBuffer());
    jobs.assertCurrent(job);
    if (action==="rotate") {
      const {PDFDocument,degrees}=window.PDFLib;
      const out=await PDFDocument.load(data);
      jobs.assertCurrent(job);
      if (out.getPageCount()!==pdf.numPages) throw Error();
      const angle=Number(choice("angle"));
      for(const p of out.getPages()) p.setRotation(degrees((p.getRotation().angle+angle+360)%360));
      data=await out.save();
    }
    return {data,state:"success",info:action==="rename"?"元のPDF":"回転済み"};
  } finally { await pdf.destroy().catch(()=>{}); }
}
async function start(retry,job) {
  const action=choice("operation"),limit=parseTargetMB($("target").value);
  if (action==="compress") requireBatch(limit,"目標は0.1〜50 MBの範囲で0.1 MB刻みで指定してください。");
  if (!retry) clear();
  else {
    $("ack").checked=false;
    for(const r of rows) if (r.state==="fail") r.state="wait";
  }
  $("summary").hidden=true;
  draw();
  let total=rows.reduce((sum,r)=>sum+(r.data?.byteLength??0),0);
  for(const [i,r] of rows.entries()) {
    jobs.assertCurrent(job);
    if (r.state!=="wait") continue;
    say("処理中 "+(i+1)+" / "+rows.length+"件");
    r.state="processing";
    status(r);
    try {
      const result=await processOne(r,action,limit,job);
      jobs.assertCurrent(job);
      total+=result.data.byteLength;
      validateBudget(total);
      Object.assign(r,result);
      r.info+=" ・ "+r.pages+"ページ ・ "+decimalMB(r.data.byteLength);
    } catch (e) {
      jobs.assertCurrent(job);
      if (e instanceof BatchError) throw e;
      r.state="fail";
      r.info="破損・保護・ページ数・通信環境を確認してください。";
    }
    status(r);
  }
  draw();
  summarize();
  say("処理が終わりました。各ファイルの結果を確認してください。");
  return "plan";
}
async function buildZip(job) {
  const selected=verify(rows,$("ack").checked);
  say("ZIPを作成中…");
  const Zip=await zipEngine();
  jobs.assertCurrent(job);
  const zip=new Zip();
  for(const r of selected) zip.file(r.name,r.data,{createFolders:false});
  const blob=await zip.generateAsync({type:"blob",compression:"STORE"});
  jobs.assertCurrent(job);
  validateBudget(blob.size);
  $("download").href=URL.createObjectURL(blob);
  $("download").textContent=selected.length+"件のZIPを保存（"+decimalMB(blob.size)+"）";
  $("download").hidden=false;
  $("zip").hidden=true;
  say("ZIPを作成しました。");
  return "download";
}
async function run(fn) {
  if (busy) return;
  revoke();
  const job=jobs.begin();
  busy=$("controls").inert=$("reset").disabled=true;
  $("cancel").hidden=false;
  focus("status");
  let next;
  try {
    next=await fn(job);
    jobs.assertCurrent(job);
  } catch (e) {
    clear("stop");
    draw();
    say(job.signal.aborted?"中止して出力を破棄しました。":e instanceof BatchError?e.message:
      "処理できませんでした。通信状態やファイルを確認してください。");
    next="status";
  } finally {
    busy=$("controls").inert=$("reset").disabled=false;
    $("cancel").hidden=true;
    focus(next);
  }
}
$("choose").disabled=false;
$("choose").onclick=()=>$("file").click();
$("file").onchange=e=>{const files=Array.from(e.target.files);e.target.value="";load(files);};
$("options").oninput=setup;
$("ack").oninput=summarize;
$("make").onclick=()=>run(job=>start(false,job));
$("retry").onclick=()=>run(job=>start(true,job));
$("zip").onclick=()=>run(buildZip);
$("cancel").onclick=()=>{jobs.invalidate();say("中止処理中…");};
$("reset").onclick=()=>{reset();focus("choose");};
window.ondragover=e=>e.preventDefault();
window.ondrop=e=>{e.preventDefault();load(Array.from(e.dataTransfer.files));};
window.addEventListener("pagehide",reset);
