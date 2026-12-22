import {zipEngine} from "../engines.mjs";
import {flatten} from "../tools/flatten.mjs";
import {validate,ensure} from "./plan.mjs";

export function checkBudget(size) {
  ensure(size<=100*1024**2,"100 MiBを超えました。120 dpiで再作成するか、原稿と名簿を分けてください。");
}

export async function generate(pdf,plan,rows,revision,signal,progress) {
  validate(plan,rows);
  const outputs=[];
  let total=0;
  for (const [index,p] of plan.people.entries()) {
    signal.throwIfAborted();
    const bytes=await flatten({purpose:"individual",format:"jpeg",dpi:plan.dpi,pdf,pageNos:p.pages,signal,
      onProgress:n=>progress(index+1,plan.people.length,index*plan.step+n,plan.people.length*plan.step)});
    signal.throwIfAborted();
    total+=bytes.length;
    checkBudget(total);
    outputs.push({revision,id:p.id,entry:p.entry,pages:[...p.pages],bytes,checked:false});
  }
  return outputs;
}

// Only files opened and fully rendered by the operator can acquire a proof count.
export function ready(plan,rows,outputs,revision) {
  validate(plan,rows);
  ensure(outputs.length===plan.people.length,"対象者数を確認してください。");
  let total=0;
  for (const [i,p] of plan.people.entries()) {
    const file=outputs[i];
    ensure(file.checked && file.revision===revision && file.id===p.id && file.entry===p.entry &&
      file.proofCount===plan.step && file.pages.length===plan.step &&
      file.pages.every((n,k)=>n===p.pages[k]) && file.bytes.length>0,
      "変更や未確認のページがあります。確認し直してください。");
    total+=file.bytes.length;
  }
  checkBudget(total);
}

export async function archive(plan,rows,outputs,revision,signal) {
  ready(plan,rows,outputs,revision);
  const Zip=await zipEngine();
  signal.throwIfAborted();
  const zip=new Zip();
  for (const file of outputs) zip.file(file.entry,file.bytes,{createFolders:false});
  const entries=Object.keys(zip.files);
  ensure(entries.length===outputs.length && outputs.every(f=>zip.file(f.entry)),
    "保存名が重複しています。設定を確認してください。");
  const blob=await zip.generateAsync({type:"blob",compression:"STORE"});
  signal.throwIfAborted();
  checkBudget(blob.size);
  return blob;
}
