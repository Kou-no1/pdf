import {makeSafeEntry,checkUnique} from "../tools/names.mjs";

export const MiB=1024**2;
export class BatchError extends Error {}
export function requireBatch(condition,message) {
  if (!condition) throw new BatchError(message);
}
export function validateFiles(files) {
  requireBatch(files.length>=1 && files.length<=10,"PDFを1〜10件選択してください。");
  requireBatch(files.every(f=>/\.pdf$/i.test(f.name) && !/zip/i.test(f.type)),"PDFだけを選択してください。ZIPには対応していません。");
  requireBatch(files.reduce((n,f)=>n+f.size,0)<=50*MiB,"入力の合計が50 MiBを超えました。件数を減らしてください。");
}
export function outputNames(files,original) {
  return files.map(({name},i)=>makeSafeEntry(String(i+1).padStart(3,"0")+
    (original?"_"+name.replace(/\.pdf$/i,""):"")));
}
export function validatePages(rows) {
  requireBatch(rows.every(r=>r.pages>=0 && r.pages<=50),"1件50ページ以内で選択してください。");
  requireBatch(rows.reduce((n,r)=>n+r.pages,0)<=100,"合計100ページを超えました。件数を減らしてください。");
}
export function validateBudget(bytes) {
  requireBatch(bytes<=100*MiB,"100 MiBを超えました。件数を減らしてください。");
}
export function targets(rows) {
  const include=[],exclude=[];
  for (const r of rows) {
    if (r.state==="success" || (r.state==="over" && r.approved)) include.push(r);
    else exclude.push(r);
  }
  return {include,exclude};
}
export function verify(rows,ack) {
  validatePages(rows);
  requireBatch(rows.every(r=>["success","over","fail"].includes(r.state)),"処理が完了していません。");
  const {include,exclude}=targets(rows);
  requireBatch(include.length>0 && (!exclude.length || ack),"保存対象と除外したファイルを確認してください。");
  requireBatch(checkUnique(include.map(r=>r.name)),"保存名が重複しています。");
  requireBatch(include.every(r=>r.data?.byteLength && r.pages>0),"失敗したファイルを再試行してください。");
  validateBudget(include.reduce((n,r)=>n+r.data.byteLength,0));
  return include;
}
