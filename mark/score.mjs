import {$} from "../tools/io.mjs";

const validCount=n=>Number.isInteger(n) && n>=1 && n<=100;

// Keep a missing grade distinct from an explicit zero.
export function points(full,symbol,partial) {
  if (!validCount(full)) throw RangeError("配点は1〜100の整数にしてください。");
  if (symbol==="○")return full;
  if (symbol==="×")return 0;
  if (symbol==="△") {
    if (full===1)throw RangeError("1点問題には△を使えません。");
    if (!Number.isInteger(partial) || partial<=0 || partial>=full)
      throw RangeError("△の獲得点は1〜"+(full-1)+"の整数で入力してください。");
    return partial;
  }
  throw RangeError("○、△、×のいずれかを選んでください。");
}

// The annotations themselves are the grade book. Undo, erasing and replacing
// a mark must never leave a parallel accumulator with a different score.
export function tally(count,pages) {
  if (!validCount(count))throw RangeError("問題数は1〜100の整数にしてください。");
  const rows=Array(count).fill(null);
  let total=0,max=0,done=0;
  for (const [page,marks] of pages.entries())for(const m of marks) {
    if (!m.grade)continue;
    const {number,full,symbol,earned}=m.grade;
    if (!validCount(number) || number>count || rows[number-1] ||
        points(full,symbol,earned)!==earned)throw RangeError("採点印を確認してください。");
    rows[number-1]={mark:m,page};
    done++;
    total+=earned;
    max+=full;
  }
  return {rows,done,total:done===count ? total : null,max};
}

const panel=`
<section id="scorePanel" hidden>
<h3>1人分を採点</h3>
<p>1人分の答案だけを開いてください。採点印とコメントは保存するPDFに入ります。別のPDFを開くと採点内容は消えます。</p>
<div id="scoreSetup" class="row">
<label>問題数 <input id="scoreCount" type="number" min="1" max="100" value="3" autocomplete="off"></label>
<button id="scoreBegin">採点を始める</button>
</div>
<div id="scoreForm" hidden>
<div class="row">
<label>問題番号 <select id="scoreNumber" data-view></select></label>
<label>配点 <input id="scoreFull" type="number" min="1" max="100" autocomplete="off"></label>
<label>判定 <select id="scoreSymbol"><option value="">選択</option><option>○</option><option>△</option><option>×</option></select></label>
<label>獲得点 <input id="scoreEarned" type="number" min="1" autocomplete="off"></label>
</div>
<p>○は満点、×は0点、△は1点から配点未満の整数です。</p>
<label>コメント（任意） <input type="text" id="scoreComment" maxlength="60" spellcheck="false" autocomplete="off"></label>
<p>紙面をタップして置くか、用紙の左上からの位置を指定します。同じ問題の印は置き換わります。</p>
<div class="row">
<label>左 <input id="scoreX" type="number" min="0" max="100" step="any" data-view autocomplete="off">%</label>
<label>上 <input id="scoreY" type="number" min="0" max="100" step="any" data-view autocomplete="off">%</label>
<button id="scorePlace">この位置で採点</button>
<button id="scoreDelete">未採点に戻す</button>
<button id="scoreCancel">入力を取り消す</button>
</div>
</div>
<p id="scoreMessage" role="status"></p>
</section>
<section id="scoreReview" hidden>
<h3>全問の確認</h3>
<p id="scoreStatus" role="status"></p>
<ul id="scoreRows"></ul>
<div class="row">
<label>1ページ目の合計位置 <select id="scoreCorner"><option value="tr">右上</option><option value="tl">左上</option><option value="br">右下</option><option value="bl">左下</option></select></label>
<button id="scoreConfirm">全問を確認して合計を確定</button>
<button id="scoreStop" class="danger">採点をやめて採点印をすべて消す</button>
</div>
</section>`;

const key=n=>"score-"+n;

function annotation(ctx,text,{width,height},x,y,size) {
  ctx.save();
  ctx.font="bold "+size+"px sans-serif";
  const w=(ctx.measureText(text).width+2)/width, h=size*1.3/height;
  ctx.restore();
  if(w>1 || h>1)throw RangeError("用紙に収まりません。コメントを短くしてください。");
  x=Math.min(x,1-w);
  y=Math.min(y,1-h);
  return {kind:"text",x,y,endX:x+w,endY:y+h,text,size};
}

export function scoring({change,refresh,clear,getPages,getHistories,getIndex,getSize}) {
  $("palette").insertAdjacentHTML("beforeend",'<label><input data-view type="radio" name="pen" value="score">1人分を採点</label>');
  $("hint").insertAdjacentHTML("afterend",panel);
  $("make").before($("scoreReview"));

  let count=0,dirty=false,confirmed=false,summary;
  const number=()=>Number($("scoreNumber").value);
  const current=()=>summary?.rows[number()-1];
  const full=$("scoreFull"),symbol=$("scoreSymbol"),earned=$("scoreEarned");
  function message(text) {
    $("scoreMessage").textContent=text;
    if(text)$("scoreMessage").scrollIntoView({block:"nearest"});
  }
  function reset() {
    count=0;
    dirty=confirmed=false;
    summary=null;
    $("scoreRows").replaceChildren();
    $("scoreNumber").replaceChildren();
    $("scoreReview").hidden=$("scoreForm").hidden=true;
    $("scoreSetup").hidden=false;
    $("scoreCount").value="3";
    $("scoreCorner").value="tr";
    $("scoreStatus").textContent="";
    for(const id of ["scoreFull","scoreSymbol","scoreEarned","scoreComment","scoreX","scoreY"])$(id).value="";
    message("");
  }
  function verdict() {
    const n=full.valueAsNumber;
    symbol.querySelector("option:nth-child(3)").disabled=!validCount(n) || n===1;
    earned.readOnly=symbol.value!=="△";
    earned.max=String(n-1);
    if (earned.readOnly)earned.value=symbol.value==="○" ? full.value : symbol.value==="×" ? "0" : "";
  }
  function status() {
    $("scoreNumber").disabled=dirty;
    $("scoreCancel").disabled=!dirty;
    $("scoreDelete").disabled=!current();
    $("scoreConfirm").disabled=confirmed || dirty || summary.total===null;
    $("scoreStatus").textContent=dirty ? "未反映の入力があります。採点するか入力を取り消してください。" :
      summary.total===null ? summary.done+" / "+count+"問を採点。未採点の問題があります。" :
      (confirmed ? "合計確定 " : "未確定 ")+summary.total+" / "+summary.max+"点"+
      (confirmed ? "。保存前に合計の位置を確認してください。" : "。各問の点数とコメントを確認してください。");
    refresh();
  }
  function select() {
    const m=current()?.mark,g=m?.grade;
    dirty=false;
    full.value=g?.full??10;
    symbol.value=g?.symbol??"";
    earned.value=g?.earned??"";
    $("scoreComment").value=g?.comment??"";
    $("scoreX").value=m ? m.x*100 : 5;
    $("scoreY").value=m ? m.y*100 : 10+((number()-1)%10)*8;
    verdict();
    message("");
    status();
  }
  function sync() {
    if (!count)return;
    confirmed=false;
    const prior=current()?.mark;
    summary=tally(count,getPages());
    $("scoreRows").replaceChildren(...summary.rows.map((row,i)=>{
      const li=document.createElement("li");
      li.textContent=row ? row.mark.text+"（"+(row.page+1)+"ページ）" : "問"+(i+1)+" 未採点";
      return li;
    }));
    if(!dirty || prior!==current()?.mark)select();
    else status();
  }
  $("scoreBegin").onclick=()=>{
    const n=$("scoreCount").valueAsNumber;
    if(!validCount(n))return message("問題数は1〜100の整数にしてください。");
    clear();
    count=n;
    $("scoreNumber").replaceChildren(...Array.from({length:n},(_,i)=>new Option("問"+(i+1),String(i+1))));
    $("scoreForm").hidden=$("scoreReview").hidden=false;
    $("scoreSetup").hidden=true;
    sync();
    $("scoreNumber").focus();
  };
  $("scoreNumber").onchange=select;
  $("scoreCancel").onclick=select;
  $("scoreForm").oninput=e=>{
    if(e.target===$("scoreNumber"))return;
    if(e.target===symbol || e.target===full)earned.value="";
    dirty=true;
    confirmed=false;
    clear();
    verdict();
    status();
  };
  function place(position) {
    if(!count)return message("問題数を決めて採点を始めてください。");
    const old=current();
    if(old && old.page!==getIndex())return message((old.page+1)+"ページで変更するか、元の印を消してから置き直してください。");
    const x=position?.x??$("scoreX").valueAsNumber/100;
    const y=position?.y??$("scoreY").valueAsNumber/100;
    if(!(x>=0 && x<=1 && y>=0 && y<=1))return message("位置は0〜100%で指定してください。");
    const n=number(),max=full.valueAsNumber,comment=$("scoreComment").value.trim();
    let mark;
    try {
      const value=points(max,symbol.value,earned.valueAsNumber);
      const text="問"+n+" "+symbol.value+" "+value+"/"+max+"点"+(comment?"  "+comment:"");
      mark=annotation($("canvas").getContext("2d"),text,getSize(),x,y,13);
      mark.grade={number:n,full:max,symbol:symbol.value,earned:value,comment};
    } catch(error) {return message(error.message);}
    if (getPages()[getIndex()].some(item=>item.grade && item.grade.number!==n &&
        item.x<mark.endX && item.endX>mark.x && item.y<mark.endY && item.endY>mark.y)) {
      return message("採点印が重なります。位置をずらしてください。");
    }
    mark.uid=mark.batch=key(n);
    dirty=false;
    change(()=>{
      // An undo on another page must never restore a second grade after
      // an erased question is reassigned to this page.
      getHistories().forEach((h,i)=>{
        if(i!==getIndex())h.discard(mark.batch);
        else h.put(mark);
      });
    });
    const next=summary.rows.indexOf(null);
    if(next>=0) {
      $("scoreNumber").value=String(next+1);
      select();
    }
    message("問"+n+"の採点印を反映しました。"+(next>=0 ? "次は問"+(next+1)+"です。" : "下の一覧で全問を確認してください。"));
  }
  $("scorePlace").onclick=()=>place();
  $("scoreDelete").onclick=()=>{
    const row=current();
    if(row)change(()=>getHistories()[row.page].put(null,row.mark.uid));
  };
  $("scoreStop").onclick=()=>{
    if(!confirm("全問の印・点数・コメントを消して採点を終了しますか？ 元に戻せません。"))return;
    change(()=>{
      for(const h of getHistories())for(let n=1;n<=count;n++)h.discard(key(n));
      reset();
    });
  };
  $("scoreCorner").oninput=()=>{confirmed=false;status();};
  $("scoreConfirm").onclick=()=>{
    if(dirty || summary.total===null)return;
    clear();
    confirmed=true;
    status();
  };
  function decorate(ctx,items,page,size) {
    if(page!==0 || !confirmed)return items;
    const corner=$("scoreCorner").value;
    const text="合計 "+summary.total+"/"+summary.max+"点";
    const font=Math.min(18,size.width/22,size.height/5);
    const total=annotation(ctx,text,size,corner.endsWith("r") ? .98 : .02,corner.startsWith("b") ? .98 : .02,font);
    return [...items,total];
  }
  window.addEventListener("pagehide",reset);
  return {reset,sync,place,decorate,active:()=>count>0,blocked:()=>count>0 && (!confirmed || dirty || summary.total===null)};
}
