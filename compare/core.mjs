import {fitPage} from "../image/core.mjs";

export function align(countA,countB) {
  return Array.from({length:Math.max(countA,countB)},(_,i)=>
    [i<countA?i+1:null,i<countB?i+1:null]);
}

export function insertGap(pairs,index,side) {
  if (!pairs[index]?.every(Boolean) || (side!==0 && side!==1)) throw Error("対応がありません。");
  const columns=[0,1].map(k=>pairs.map(pair=>pair[k]));
  columns[side].splice(index,0,null);
  columns[1-side].push(null);
  return columns[0].map((a,i)=>[a,columns[1][i]]).filter(row=>row.some(Boolean));
}

// Compute the scale once for both rotated crop boxes, never fit them independently.
export function frame(views) {
  const actual=views.filter(Boolean);
  const width=Math.max(...actual.map(v=>v.width));
  const height=Math.max(...actual.map(v=>v.height));
  const sizeDiff=actual.some(v=>Math.abs(width-v.width)>.01 || Math.abs(height-v.height)>.01);
  return {...fitPage(width,height,120,3600,6000000),sizeDiff};
}

export function diffRows(a,b,width,startY,threshold,tiles) {
  let count=0;
  const columns=Math.ceil(width/20);
  for (let i=0;i<a.length;i+=4) {
    const diff=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
    if (diff===0 || diff<threshold) continue;
    count++;
    const n=i/4;
    tiles[Math.floor((Math.floor(n/width)+startY)/20)*columns+Math.floor(n%width/20)]=1;
  }
  return count;
}

export function describe(pair,diff) {
  if (!pair[0]) return "追加";
  if (!pair[1]) return "削除";
  const description=diff.count?"変更 "+diff.count.toLocaleString("ja-JP")+"画素":"画素差なし";
  return diff.sizeDiff?"用紙サイズ違い ／ "+description:description;
}
