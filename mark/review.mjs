import {$,render,check,say} from "../tools/io.mjs";
import {openProof,delayedConfirm} from "../tools/review.mjs";

// Derive the proof from the same bytes later passed to finish, never the editor canvas.
export function review(run, edit) {
  let proof, pageNo=0;
  const canvas=$("proofCanvas"), confirmation=delayedConfirm($("confirmProof"));
  function dispose() {
    const previous=proof;
    proof=null;
    previous?.document.destroy().catch(()=>{});
    canvas.width=canvas.height=0;
    $("proof").hidden=true;
    confirmation.lock();
  }

  async function display(no, signal) {
    const active=proof;
    confirmation.lock();
    $("proofPrev").disabled=$("proofNext").disabled=true;
    $("proofState").textContent="保存用のPDFを読み込んでいます…";
    const page=await active.document.getPage(no);
    try {
      await render(page,180,canvas,6000000,signal);
    } finally { page.cleanup(); }
    signal.throwIfAborted();
    check(active===proof && canvas.width && canvas.height,"結果を再作成してください。");
    pageNo=no;
    $("proof").hidden=false;
    const total=active.document.numPages;
    const done=active.checked.has(no);
    $("proofState").textContent=no+" / "+total+" ページ（"+(done?"確認済み":"未確認")+"）・全体で"+active.checked.size+"ページを確認";
    $("proofPrev").disabled=no===1;
    $("proofNext").disabled=no===total;
    if (!done) confirmation.arm(()=>active===proof && pageNo===no && !active.checked.has(no));
    canvas.parentElement.scrollTo(0,0);
    $("proofTitle").focus();
    $("proofTitle").scrollIntoView({block:"start"});
  }

  async function begin(bytes, count, total, signal) {
    const document=await openProof(bytes);
    proof={bytes,document,count,checked:new Set()};
    signal.throwIfAborted();
    check(document.numPages===total,"作成したページ数が一致しません。");
    say("保存する前に、全ページの結果を確認してください。");
    await display(1,signal);
  }
  $("proofZoom").onchange=()=>canvas.classList.toggle("zoom",$("proofZoom").checked);
  $("proofPrev").onclick=()=>run(({signal})=>display(pageNo-1,signal),true,false);
  $("proofNext").onclick=()=>run(({signal})=>display(pageNo+1,signal),true,false);
  $("editProof").onclick=()=>edit(pageNo-1);
  $("confirmProof").onclick=()=>run(({finish,signal})=>{
    const {checked,document,bytes,count}=proof;
    checked.add(pageNo);
    for(let i=1;i<=document.numPages;i++) {
      if(!checked.has(i))return display(i,signal);
    }
    dispose();
    finish(bytes,"黒塗り済み.pdf","黒塗り "+count+"か所。全ページ確認済み。枠外の情報と元のファイルは残ります。",true);
  },true,false);
  return {begin,dispose};
}
