import {zipEngine} from "../engines.mjs";
import {straighten} from "../docx/deskew.mjs";
import {startOCR} from "../docx/ocr.mjs";
import {$,say,check,choice,render,encode,setup} from "../tools/io.mjs";
import {grid,table,words,column,workbook} from "./core.mjs";

const canvas=$("preview");
function reset() {
  $("cells").replaceChildren();
  $("review").hidden=true;
  canvas.width=canvas.height=0;
}
const {run,clear}=setup("excel",pdf=>{
  reset();
  $("page").max=pdf.numPages;
  $("page").value=1;
});
$("work").addEventListener("input",e=>{
  if (!$("review").contains(e.target)) reset();
});
const readCells=()=>Array.from($("cells").rows).slice(1).map(row=>Array.from(row.querySelectorAll("input"),cell=>cell.value));
function draw(rows) {
  clear();
  const n=rows.length,m=rows[0].length;
  const cells=$("cells");
  cells.replaceChildren();
  const header=cells.insertRow();
  header.append(document.createElement("th"));
  for (let j=0;j<m;j++) {
    const th=document.createElement("th");
    th.textContent=column(j);
    header.append(th);
  }
  rows.forEach((row,i)=>{
    const tr=cells.insertRow();
    const th=document.createElement("th");
    th.textContent=i+1;
    tr.append(th);
    row.forEach((text,j)=>{
      const input=document.createElement("input");
      input.type="text";
      input.spellcheck=false;
      input.autocomplete="off";
      input.setAttribute("autocorrect","off");
      input.setAttribute("aria-label",column(j)+(i+1));
      input.value=text;
      tr.insertCell().append(input);
    });
  });
  $("shape").textContent=n+"行 × "+m+"列";
  $("addRow").disabled=n>=500 || (n+1)*m>3000;
  $("addCol").disabled=m>=40 || n*(m+1)>3000;
}
$("addRow").onclick=()=>{
  const rows=readCells();
  draw([...rows,rows[0].map(()=>"")]);
};
$("addCol").onclick=()=>draw(readCells().map(row=>[...row,""]));

async function scanCells({x,y},recognize,signal) {
  const cell=document.createElement("canvas");
  const rows=[];
  for (let i=1;i<y.length;i++) {
    const row=[];
    for (let j=1;j<x.length;j++) {
      signal.throwIfAborted();
      say("表を読み取り中 "+i+" / "+(y.length-1)+"行 ・ "+j+"列目");
      const w=x[j]-x[j-1]-8, h=y[i]-y[i-1]-8;
      if (w<=0 || h<=0) { row.push(""); continue; }
      cell.width=w+24;
      cell.height=h+24;
      const ctx=cell.getContext("2d");
      ctx.fillStyle="white";
      ctx.fillRect(0,0,cell.width,cell.height);
      ctx.drawImage(canvas,x[j-1]+4,y[i-1]+4,w,h,12,12,w,h);
      row.push(await recognize(await encode(cell),"cell"));
    }
    rows.push(row);
  }
  cell.width=cell.height=0;
  return rows;
}

$("read").onclick=()=>run(async ({pdf,signal})=>{
  reset();
  const n=$("page").valueAsNumber;
  check(Number.isInteger(n) && $("page").checkValidity(),"1〜"+pdf.numPages+"のページを指定してください。");
  say("表を探しています…");
  const scan=choice("source")==="scan";
  const page=await pdf.getPage(n);
  let rows, rules;
  try {
    const {ctx,viewport}=await render(page,scan?220:144,canvas);
    if (scan && $("deskew").checked) straighten(canvas);
    rules=grid(ctx.getImageData(0,0,canvas.width,canvas.height));
    if (rules) {
      const r=rules.y.length-1,c=rules.x.length-1;
      check(r<=500 && c<=40 && r*c<=3000,"表が大きすぎます。最大500行・40列、合計3000セルまでです。");
    }
    if (scan) {
      say("日本語OCRを準備しています…");
      const recognize=await startOCR(signal);
      if (rules && (rules.x.length-1)*(rules.y.length-1)<=200) {
        rows=await scanCells(rules,recognize,signal);
      } else {
        const tsv=await recognize(await encode(canvas),"words");
        rows=table(words(tsv),rules);
      }
    } else {
      const {items}=await page.getTextContent();
      const parts=items.filter(item=>item.str?.trim()).map(item=>{
        const [x,y]=viewport.convertToViewportPoint(item.transform[4],item.transform[5]);
        const h=item.height*viewport.scale;
        return {x,y:y-h*.4,h,w:item.width*viewport.scale,text:item.str};
      });
      rows=table(parts,rules);
    }
    signal.throwIfAborted();
  } catch(e) {
    check(!(e instanceof RangeError),"行か列が多すぎます。最大500行・40列までです。");
    throw e;
  } finally { page.cleanup(); }
  check(rows.length && rows.length*rows[0].length<=3000 && rows.some(row=>row.some(Boolean)),
    scan ? "表を読み取れませんでした。向きや印刷の濃さを確認してください。" : "文字を取り出せませんでした。スキャンした表はOCRを選んでください。");
  draw(rows);
  $("method").textContent=rules ? "罫線で囲まれた範囲を抽出しました。表の外の文字は含みません。" : "文字の位置から列を推定しました。列のずれにご注意ください。";
  $("review").hidden=false;
  say(n+"ページ目を読み取りました。");
  $("reviewTitle").focus();
});
$("make").onclick=()=>run(async ({finish})=>{
  const rows=readCells();
  check(rows.every(row=>row.every(v=>v.length<=32767)) && rows.flat().reduce((sum,v)=>sum+v.length,0)<=2000000,
    "文字数が多すぎます。1セル32767文字、全体200万文字までです。");
  const Zip=await zipEngine();
  const data=await workbook(new Zip(),rows).generateAsync({type:"uint8array",compression:"DEFLATE"});
  finish(data,"表.xlsx",$("shape").textContent+" ・ "+$("page").value+"ページ目");
},false);
