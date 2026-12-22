import {$,choice,say,openPdf,render} from "../tools/io.mjs";
import {openProof,delayedConfirm} from "../tools/review.mjs";
import {createJob} from "../tools/job.mjs";
import {parseRoster,RosterError} from "./roster.mjs";
import {assign,exclusions,swap,ensure,PlanError} from "./plan.mjs";
import {generate,ready,archive} from "./export.mjs";

import {installMatcher} from "./match-ui.mjs";

const jobs=createJob(), confirmation=delayedConfirm($("confirm"));
let pdf,rows=[],plan,outputs=[],revision=0,reviewIndex,skipIndex,busy=false;

const matcher=installMatcher({run,invalidate:clearOutput,getPlan:()=>plan,getPdf:()=>pdf,enableMake});
function enableMake() {
  const viewed=plan && (!plan.excluded.length || skipIndex===plan.excluded.length-1);
  $("make").disabled=!viewed || !matcher.done();
}

function focus(id) {
  $(id).focus({preventScroll:true});
  $(id).scrollIntoView({block:"start"});
}
function release(box) {
  for (const canvas of $(box).querySelectorAll("canvas")) canvas.width=canvas.height=0;
  $(box).replaceChildren();
}
function clearOutput() {
  matcher.clearDecision();
  matcher.forget();
  revision++;
  outputs=[];
  if ($("download").hasAttribute("href")) URL.revokeObjectURL($("download").href);
  $("download").removeAttribute("href");
  $("download").hidden=$("final").hidden=$("review").hidden=true;
  confirmation.lock();
  $("zip").hidden=false;
  for (const key of ["reviewName","progress","finalExcluded","summary"]) $(key).textContent="";
  release("proof");
}
function clearPlan() {
  matcher.reset();
  skipIndex=-1;
  clearOutput();
  plan=null;
  $("mapping").replaceChildren();
  $("allocation").hidden=true;
  $("make").disabled=true;
  $("skipLabel").textContent="";
  release("skipPage");
}
function clearRoster() {
  clearPlan();
  rows=[];
  $("rosterRows").replaceChildren();
  $("work").hidden=$("rosterView").hidden=true;
  for (const key of ["encoding","excludedPeople","count"]) $(key).textContent="";
  $("withName").checked=false;
  for (const key of ["exclude","a","b","x","y"]) $(key).value="";
}
function reset() {
  jobs.dispose();
  clearRoster();
  pdf?.destroy().catch(()=>{});
  pdf=null;
  $("source").textContent="";
  $("status").classList.remove("error");
  $("roster").hidden=true;
  $("step").value=1;
  document.querySelector('[value="150"]').checked=true;
  $("zoom").checked=false;
  $("proof").classList.remove("zoom");
  $("paste").value="";
  say("PDFを選択してください。");
}
async function run(fn) {
  if (busy) return;
  const job=jobs.begin();
  $("status").classList.remove("error");
  if (["make","zip","matchRun"].includes(document.activeElement?.id)) $("status").scrollIntoView({block:"start"});
  busy=$("controls").inert=$("reset").disabled=true;
  $("cancel").hidden=false;
  let next;
  try {
    next=await fn(job);
    jobs.assertCurrent(job);
  } catch (e) {
    clearOutput();
    $("status").classList.add("error");
    say(job.signal.aborted?"処理を中止しました。":e instanceof PlanError || e instanceof RosterError ? e.message :
      "処理できませんでした。原稿の破損・保護・容量や通信状態を確認し、再試行してください。");
    next="status";
  } finally {
    busy=$("controls").inert=$("reset").disabled=false;
    $("cancel").hidden=true;
    if (next) focus(next);
  }
}
$("cancel").onclick=()=>{ jobs.invalidate(); say("中止処理中…"); };
$("reset").onclick=()=>{ reset(); focus("choose"); };
window.addEventListener("pagehide",reset);
window.addEventListener("pageshow",e=>{ if (e.persisted) location.reload(); });

function load(files) {
  if (busy) return;
  reset();
  return run(async job=>{
    ensure(files.length===1 && files[0].size && files[0].size<=50*1024**2,
      "50 MiB以内のPDFを1件選択してください。");
    ensure(window.PDFLib,"PDF作成の準備に失敗しました。再読み込みしてください。");
    say("原稿を開いています…");
    const src=await openPdf(files[0],{pages:100,bytes:50*1024**2},job.signal);
    if (job.signal.aborted) await src.destroy();
    jobs.assertCurrent(job);
    pdf=src;
    $("source").textContent="原稿 "+pdf.numPages+"ページ";
    $("roster").hidden=false;
    say("名簿を読み込んでください。");
    return "pick";
  });
}
$("choose").disabled=false;
$("choose").onclick=()=>$("file").click();
$("file").onchange=e=>{ const files=Array.from(e.target.files); e.target.value=""; if (files.length) load(files); };
window.ondragover=e=>e.preventDefault();
window.ondrop=e=>{e.preventDefault(); load(Array.from(e.dataTransfer.files));};
ToolboxTransfer.receive("individual",load);

function addRow(id,values) {
  const tr=$(id).insertRow();
  const labels=$(id).parentNode.tHead.rows[0].cells;
  values.forEach((value,i)=>{
    const td=tr.insertCell();
    td.dataset.label=labels[i].textContent;
    td.append(value);
  });
}
function excludedSummary() {
  const absent=rows.filter(p=>p.absent).map(p=>p.id);
  return "今回は対象外 "+absent.length+"人"+(absent.length?"（"+absent.join("、")+"）":"");
}
function changed() {
  $("status").classList.remove("error");
  clearPlan();
  const active=rows.filter(p=>!p.absent);
  $("withName").disabled=!active.length || active.some(p=>!p.name);
  if ($("withName").disabled) $("withName").checked=false;
  $("excludedPeople").textContent=excludedSummary();
  $("count").textContent="対象 "+active.length+"人 ／ 原稿 "+pdf.numPages+"ページ";
  say("対象者と原稿の順序を確認して割り当ててください。");
}
$("settings").oninput=changed;
$("paste").oninput=()=>{
  if (!busy) { clearRoster(); say("貼り付けた名簿を読み込んでください。"); }
};
function read(file) {
  return run(async job=>{
    clearRoster();
    if (file) {
      $("paste").value="";
      ensure(file.size<=1024**2,"名簿は1 MiB以内で指定してください。");
    }
    const input=file?await file.arrayBuffer():$("paste").value;
    jobs.assertCurrent(job);
    const parsed=parseRoster(input);
    rows=parsed.rows;
    $("encoding").textContent=parsed.encoding+" ・ 名簿 "+rows.length+"人";
    for (const person of rows) {
      const box=document.createElement("input"), label=document.createElement("label");
      box.type="checkbox";
      box.autocomplete="off";
      box.setAttribute("aria-label",person.id+"番を今回は対象外");
      box.oninput=()=>{person.absent=box.checked;changed();};
      label.append(box,"今回は対象外");
      addRow("rosterRows",[person.id,person.name||"—",label]);
    }
    $("work").hidden=$("rosterView").hidden=false;
    changed();
    return "encoding";
  });
}
$("read").onclick=()=>read();
$("pick").onclick=()=>$("rosterFile").click();
$("rosterFile").onchange=e=>{const file=e.target.files[0]; e.target.value=""; if (file) read(file);};

async function display(source,n,host,job) {
  const page=await source.getPage(n);
  const canvas=document.createElement("canvas");
  try {
    jobs.assertCurrent(job);
    // Five-page proofs stay below 6 million pixels in aggregate.
    const max=host==="skipPage"?1200000:Math.min(2200000,Math.floor(6000000/plan.step));
    await render(page,150,canvas,max,job.signal);
    jobs.assertCurrent(job);
    $(host).append(canvas);
  } finally {
    page.cleanup();
    if (!canvas.isConnected) canvas.width=canvas.height=0;
  }
}
async function showExcluded(index,job) {
  const pages=plan.excluded;
  const page=pages[index];
  release("skipPage");
  $("make").disabled=true;
  await display(pdf,page,"skipPage",job);
  jobs.assertCurrent(job);
  skipIndex=index;
  $("skipLabel").textContent="原稿 "+page+"ページ目を除外（"+(index+1)+" / "+pages.length+"）";
  enableMake();
  $("more").textContent=index+1<pages.length?"次の除外ページを確認":"最初の除外ページを表示";
  $("more").hidden=pages.length===1;
}
function allocate(kind,a,b) {
  return run(async job=>{
    const previous=plan;
    clearPlan();
    plan=kind?swap(previous,rows,kind,a.trim(),b.trim()):assign({
      rows,step:$("step").valueAsNumber,total:pdf.numPages,excluded:exclusions($("exclude").value,pdf.numPages),
      withName:$("withName").checked,dpi:Number(choice("dpi"))
    });
    if (kind) $("exclude").value=plan.excluded.join(", ");
    for (const p of plan.people) addRow("mapping",[p.id+" "+p.name,p.pages.join("、"),p.entry]);
    $("allocation").hidden=false;
    $("omitted").hidden=!plan.excluded.length;
    if (plan.excluded.length) await showExcluded(0,job);
    else enableMake();
    jobs.assertCurrent(job);
    say("割り当てを確認してPDFを作成してください。");
    return "overview";
  });
}
$("more").onclick=()=>run(job=>showExcluded((skipIndex+1)%plan.excluded.length,job));
$("assign").onclick=()=>allocate();
$("swapPages").onclick=()=>allocate("pages",$("x").value,$("y").value);
$("swapPeople").onclick=()=>allocate("people",$("a").value,$("b").value);

function progress() {
  const confirmed=outputs.filter(f=>f.checked).length;
  $("progress").textContent=outputs.length+"人中"+confirmed+"人確認 ／ 未確認"+(outputs.length-confirmed)+"人";
}
async function showProof(index,job) {
  matcher.clearDecision();
  release("proof");
  confirmation.lock();
  const file=outputs[index], person=plan.people[index];
  $("review").hidden=false;
  $("reviewName").textContent=file.id+" "+person.name+" ／ "+file.entry;
  progress();
  say("確認用のPDFを表示しています…");
  const result=await openProof(file.bytes);
  try {
    jobs.assertCurrent(job);
    ensure(result.numPages===plan.step,"ページ数が一致しません。作成し直してください。");
    for (const [i,n] of file.pages.entries()) {
      const caption=document.createElement("p"), holder=document.createElement("div");
      caption.textContent="原稿 "+n+"ページ目";
      holder.className="viewport";
      holder.id="sheet"+i;
      $("proof").append(caption,holder);
      await display(result,i+1,holder.id,job);
      jobs.assertCurrent(job);
    }
    file.proofCount=result.numPages;
  } finally { await result.destroy(); }
  jobs.assertCurrent(job);
  reviewIndex=index;
  matcher.review(index);
  confirmation.arm(()=>outputs[index]===file && reviewIndex===index && !file.checked && matcher.canConfirm(index));
  say("番号と内容を全ページ確認してください。");
  return "reviewName";
}
$("make").onclick=()=>run(async job=>{
  clearOutput();
  ensure(matcher.done(),"未処理の照合があります。");
  const files=await generate(pdf,plan,rows,revision,job.signal,(i,total,n,count)=>
    say("作成中 "+i+" / "+total+"人、"+n+" / "+count+"ページ"));
  jobs.assertCurrent(job);
  outputs=files;
  return showProof(0,job);
});
$("zoom").oninput=()=>{ $("proof").classList.toggle("zoom",$("zoom").checked); };
$("confirm").onclick=()=>run(async job=>{
  confirmation.lock();
  ensure(matcher.canConfirm(reviewIndex),"原稿の番号・氏名と割り当てを見直してください。");
  matcher.accept(reviewIndex);
  outputs[reviewIndex].checked=true;
  progress();
  const index=outputs.findIndex(f=>!f.checked);
  if (index!==-1) return showProof(index,job);
  ready(plan,rows,outputs,revision);
  matcher.clearDecision();
  release("proof");
  $("review").hidden=true;
  $("finalExcluded").textContent=excludedSummary();
  $("summary").textContent="確認済み "+outputs.length+"人 ／ "+outputs.map(f=>f.entry).join("、");
  $("final").hidden=false;
  say("全員の確認が終わりました。対象者とファイル名を確認してください。");
  return "last";
});
$("zip").onclick=()=>run(async job=>{
  ensure(matcher.approved(),"照合結果を確認してください。");
  say("ZIPを作成しています…");
  const result=await archive(plan,rows,outputs,revision,job.signal);
  jobs.assertCurrent(job);
  ready(plan,rows,outputs,revision);
  $("zip").hidden=true;
  $("download").href=URL.createObjectURL(result);
  $("download").hidden=false;
  $("summary").textContent+=" ／ ZIP "+(result.size/1024**2).toFixed(2)+" MiB";
  say(outputs.length+"人分のZIPを作成しました。");
  return "download";
});
