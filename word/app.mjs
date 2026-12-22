import {convert, DocumentError} from "./render.mjs";
import {safeBase} from "../image/core.mjs";

const $=id=>document.getElementById(id);
const say=text=>{ $("status").textContent=text; };
let controller,output,preview,download;
function reset() {
  ToolboxTransfer.invalidate();
  URL.revokeObjectURL(preview);
  URL.revokeObjectURL(download);
  $("preview").removeAttribute("src");
  $("download").removeAttribute("href");
  $("result").hidden=true;
  $("list").replaceChildren();
  $("warnings").textContent="";
  $("prev").onclick=$("forward").onclick=null;
  $("download").removeAttribute("download");
  output=null;
}
function show(item,button) {
  ToolboxTransfer.invalidate();
  for (const b of $("list").children) b.setAttribute("aria-pressed",String(b===button));
  $("warnings").hidden=!item.skipped;
  $("warnings").textContent=item.warnings.join(" ");
  output=item.file;
  URL.revokeObjectURL(download);
  download=URL.createObjectURL(output);
  $("download").href=download;
  $("download").download=output.name;
  let index=0;
  function display(i) {
    index=i;
    URL.revokeObjectURL(preview);
    preview=URL.createObjectURL(item.previews[i]);
    $("preview").src=preview;
    $("page").textContent=(i+1)+" / "+item.previews.length+"ページ";
    $("prev").disabled=i===0;
    $("forward").disabled=i===item.previews.length-1;
  }
  $("prev").onclick=()=>display(index-1);
  $("forward").onclick=()=>display(index+1);
  display(0);
}
async function load(files) {
  if (controller) return;
  reset();
  if (!files.length || files.length>10 || files.reduce((n,f)=>n+f.size,0)>50*1024**2)
    return say("10件・合計50 MiB以内で選択してください。");
  if (files.some(f=>!/[.]docx$/i.test(f.name))) return say("端末のWordでDOCX形式に保存してから選んでください。");
  controller=new AbortController();
  const {signal}=controller;
  $("choose").disabled=true;
  $("cancel").hidden=false;
  const budget={pages:0,bytes:0,unpacked:0,pixels:0};
  try {
    for (const [i,file] of files.entries()) {
      say((i+1)+"件目を開いています…");
      const result=await convert(file,budget,signal,n=>say((i+1)+"件目 ・ "+n+"ページを変換中…"));
      signal.throwIfAborted();
      const name=safeBase(file.name.slice(0,-5))+".pdf";
      result.file=new File([result.bytes],name,{type:"application/pdf"});
      delete result.bytes;
      const button=document.createElement("button");
      button.textContent=name+(result.skipped?"（要確認）":"");
      button.onclick=()=>show(result,button);
      $("list").append(button);
      if (!i) show(result,button);
    }
    $("result").hidden=false;
    $("heading").focus();
    say(files.length+"件を変換しました。文書ごとに確認して保存してください。");
  } catch(e) {
    reset();
    say(signal.aborted?"中止しました。":e instanceof DocumentError?e.message:"変換できません。保護や破損のないDOCXを選んでください。");
  } finally {
    controller=null;
    $("choose").disabled=false;
    $("cancel").hidden=true;
  }
}
window.addEventListener("DOMContentLoaded",()=>{
  if (!window.JSZip || !window.PDFLib) return say("準備に失敗しました。通信を確認し再読み込みしてください。");
  $("choose").disabled=false;
  $("choose").onclick=()=>$("file").click();
  $("file").onchange=e=>{ load(Array.from(e.target.files)); e.target.value=""; };
  $("cancel").onclick=()=>controller?.abort();
  window.ondragover=e=>e.preventDefault();
  window.ondrop=e=>{e.preventDefault();load(Array.from(e.dataTransfer.files));};
  ToolboxTransfer.buttons("word",()=>output && [output]);
});

window.addEventListener("pagehide",()=>{
  controller?.abort();
  reset();
});
