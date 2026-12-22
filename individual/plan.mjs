import {makeSafeEntry,checkUnique} from "../tools/names.mjs";

export class PlanError extends Error {}
export function ensure(test,message) { if (!test) throw new PlanError(message); }

export function exclusions(text,total) {
  const result=[];
  if (text.trim()) for (const part of text.normalize("NFKC").split(/[,、]/)) {
    const m=part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    const start=Number(m?.[1]), end=Number(m?.[2]??m?.[1]);
    ensure(start>=1 && start<=end && end<=total,"除外ページは1〜"+total+"の範囲で指定してください。");
    for (let p=start;p<=end;p++) {
      ensure(!result.includes(p),p+"ページ目の除外が重複しています。");
      result.push(p);
    }
  }
  return result.sort((a,b)=>a-b);
}

export function assign({rows,step,total,excluded,withName,dpi}) {
  const active=rows.filter(row=>!row.absent);
  ensure(rows.length<=50 && active.length>0,"対象者を1〜50人指定してください。");
  ensure(Number.isInteger(step) && step>=1 && step<=5,"1人のページ数を1〜5の整数で指定してください。");
  ensure(Number.isInteger(total) && total>=1 && total<=100,"原稿は1〜100ページで指定してください。");
  ensure([120,150].includes(dpi),"解像度を確認してください。");
  const order=Array.from({length:total},(_,i)=>i+1).filter(n=>!excluded.includes(n));
  const need=active.length*step, diff=order.length-need;
  ensure(!diff,active.length+"人 × "+step+"ページで"+need+"ページ必要です。除外後は"+order.length+"ページです。"+
    Math.abs(diff)+(diff>0?"ページ多くなっています。":"ページ不足しています。")+"対象者と除外ページを確認してください。");
  const people=active.map(({id,name},i)=>{
    ensure(!withName || name,"対象者全員に氏名がある場合のみ氏名を含められます。");
    return {id,name,entry:makeSafeEntry("個票_"+id+(withName?"_"+name:"")),pages:order.slice(i*step,i*step+step)};
  });
  const plan={total,step,dpi,excluded:[...excluded],people};
  validate(plan,rows);
  return plan;
}

export function validate({total,step,excluded,people},rows) {
  const active=rows.filter(r=>!r.absent);
  ensure(people.length>0 && people.length===active.length &&
    people.every((p,i)=>p.id===active[i].id && p.name===active[i].name && p.pages.length===step) &&
    new Set(active.map(r=>Number(r.id))).size===people.length,"対象者と割り当てを確認してください。");
  ensure(checkUnique(people.map(p=>p.entry)),"出力名が重複しています。番号を確認してください。");
  const seen=new Set(), dup=new Set(), missing=[];
  for (const n of [...excluded,...people.flatMap(p=>p.pages)]) {
    ensure(Number.isInteger(n) && n>=1 && n<=total,"ページ番号が範囲外です。");
    if (seen.has(n)) dup.add(n);
    seen.add(n);
  }
  for (let n=1;n<=total;n++) if (!seen.has(n)) missing.push(n);
  ensure(!dup.size && !missing.length,"ページの重複： "+([...dup].join(", ")||"なし")+" ／ 欠落： "+(missing.join(", ")||"なし"));
}

// Work on a copy. A rejected correction never leaves a half-updated mapping.
export function swap(plan,rows,kind,a,b) {
  const next=structuredClone(plan);
  ensure(a!==b,"異なる2つを指定してください。");
  if (kind==="people") {
    const [x,y]=[a,b].map(id=>next.people.find(p=>p.id===id));
    ensure(x && y,"対象者の番号を名簿どおりに指定してください。");
    [x.pages,y.pages]=[y.pages,x.pages];
  } else {
    const [x,y]=[a,b].map(Number);
    const valid=n=>Number.isInteger(n)&&n>=1&&n<=plan.total;
    ensure(valid(x)&&valid(y)&&x!==y,"異なる原稿ページを指定してください。");
    const replace=n=>n===x?y:n===y?x:n;
    for (const p of next.people) p.pages=p.pages.map(replace);
    ensure(!next.excluded.includes(x)||!next.excluded.includes(y),"両方とも除外ページです。");
    next.excluded=next.excluded.map(replace).sort((m,n)=>m-n);
  }
  validate(next,rows);
  return next;
}
