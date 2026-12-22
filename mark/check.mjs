import {$,check,render,encode,say} from "../tools/io.mjs";
import {parseRoster,RosterError} from "../individual/roster.mjs";
import {startOCR} from "../docx/ocr.mjs";
import {blackBox} from "./core.mjs";

// A decision refers to this exact mask on this exact page. A copy is not a substitute.
const coords=["x","y","endX","endY"];
export function decision(item,masks) {
  if (item.excluded) return "対象外";
  const m=item.mask;
  if (m && masks.some(other=>other.kind==="black" && other.uid===m.uid &&
      coords.every(key=>other[key]===m[key]))) return "採用";
  return "未判断";
}
export function termsFor(text,rows) {
  const terms=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  check(terms.length<=100 && terms.every(s=>s.length<=100),"指定語は1行100文字以内、100語までです。");
  return [...new Set([...terms,...rows.map(row=>row.name).filter(Boolean)])];
}

// Merge overlaps from the text layer and OCR only within the same page.
// A location-less match always requires separate, manual attention.
export function combine(items) {
  check(items.length<=500,"候補が多すぎます。指定語を絞り込んでください。");
  const groups=[];
  for (const item of items) {
    const candidate={...item,box:item.box && {...item.box}};
    const a=candidate.box;
    if (a) {
      for(let i=groups.length-1;i>=0;i--) {
        const b=groups[i].box;
        if (!b || groups[i].page!==candidate.page || a.x>=b.x+b.w || b.x>=a.x+a.w ||
            a.y>=b.y+b.h || b.y>=a.y+a.h) continue;
        const right=Math.max(a.x+a.w,b.x+b.w), bottom=Math.max(a.y+a.h,b.y+b.h);
        a.x=Math.min(a.x,b.x); a.y=Math.min(a.y,b.y);
        a.w=right-a.x; a.h=bottom-a.y;
        candidate.reason=[...new Set([candidate.reason,...groups[i].reason.split("・")])].join("・");
        groups.splice(i,1);
      }
    }
    groups.push(candidate);
  }
  return groups;
}

const panel=`
<details id="preflight">
<summary>隠す候補を探す（任意）</summary>
<p>電話番号・メールアドレスの形式と指定語を探します。住所・顔写真・手書き・名簿にない氏名は目で確認してください。候補の段階では隠れません。</p>
<label>指定語（1行1語、100語まで）<textarea id="checkTerms" rows="3" maxlength="10100" autocomplete="off" spellcheck="false"></textarea></label>
<details><summary>名簿の氏名も探す</summary>
<label>名簿CSV（UTF-8・Shift_JIS）<input id="checkFile" type="file" accept=".csv,.tsv,.txt"></label>
<label>または「番号」「氏名」の表を貼り付け<textarea id="checkPaste" rows="3" autocomplete="off" spellcheck="false"></textarea></label>
<button id="checkRoster">名簿を読み込む</button><button id="checkRemove">名簿を消す</button>
<p id="checkEncoding"></p><ol id="checkNames"></ol>
</details>
<button id="findText">文字層を調べる</button>
<div id="checkActive" hidden>
<p id="checkInfo" class="note"></p>
<p>画像も調べるときは開始ページを選んでください。日本語OCRで最大10ページずつ調べます。再検査したページでは候補を再確認してください。追加済みの黒枠は残ります。</p>
<div class="row"><label>開始ページ <input data-view type="number" min="1" value="1" id="checkStart"></label>
<button id="findScan">画像も調べる</button></div>
<p id="checkCount" class="notice" role="status"></p>
<div id="checkPages"></div>
<section id="checkDetail" hidden><h3 id="checkHeading" tabindex="-1"></h3>
<div class="viewport"><canvas id="checkView" aria-label="対象ページと黒枠の候補"></canvas></div>
<button id="checkVisual">このページを目視確認</button>
<div id="checkActions" hidden>
<fieldset id="checkEdges"><legend>青い枠の位置（用紙に対する％）</legend>
<div class="row">${["左","上","右","下"].map((label,i)=>`<label>${label}<input id="checkEdge${i}" type="number" min="0" max="100" step="0.1">%</label>`).join("")}</div>
<button id="checkAccept">枠を調整して採用</button></fieldset>
<p id="checkUnknown">位置が不確かです。原稿の上で手動指定してください。</p>
<button id="checkHand">手動で隠す</button><button id="checkSkip">対象外</button>
</div></section>
</div>
<p>指定語や名簿の変更時は再検査が必要です。チェックを終了しても、追加済みの黒枠は消えません。</p>
<button id="checkExit">チェックを終了して手動に戻す</button>
</details>`;

export function preflight({run,clear,show,refresh,append,getIndex,getMarks,getSize}) {
  $("palette").insertAdjacentHTML("beforebegin",panel);
  const fields=coords.map((_,i)=>$("checkEdge"+i));
  let rows=[],pages=[],terms=[],active=false,dirty=false,selected,manual,needsRoster=false;
  const masks=no=>getMarks()[no-1].filter(m=>m.kind==="black");
  const items=()=>pages.flatMap(p=>p.items);
  function blocked() {
    return active && (dirty || pages.some(p=>(!p.visual && (p.failed || !p.text)) ||
      p.items.some(item=>decision(item,masks(p.no))==="未判断")));
  }
  function closeDetail() {
    selected=manual=null;
    $("checkDetail").hidden=true;
    $("checkHeading").textContent="";
    $("checkView").width=$("checkView").height=0;
  }
  function reset(count=0) {
    active=dirty=needsRoster=false;
    rows=[]; terms=[]; pages=[];
    closeDetail();
    $("checkActive").hidden=true;
    $("checkCount").textContent=$("checkInfo").textContent=$("checkTerms").value=
      $("checkFile").value=$("checkPaste").value=$("checkEncoding").textContent="";
    $("checkPages").replaceChildren();
    $("checkNames").replaceChildren();
    $("checkStart").value=1;
    $("checkStart").max=count;
    $("preflight").open=false;
  }
  function restart() {
    closeDetail();
    if (active) {
      dirty=true;
      pages=[]; terms=[];
      $("checkPages").replaceChildren();
      $("checkCount").textContent="条件が変わりました。「文字層を調べる」から再検査してください。";
      $("findScan").disabled=true;
      refresh();
    }
  }
  function rosterChanged() {
    rows=[];
    $("checkNames").replaceChildren();
    needsRoster=Boolean($("checkPaste").value || $("checkFile").files.length);
    $("checkEncoding").textContent=needsRoster?"名簿を読み込んでください。":"";
    restart();
  }
  $("checkFile").onchange=()=>{ $("checkPaste").value=""; rosterChanged(); };
  $("checkPaste").oninput=()=>{ $("checkFile").value=""; rosterChanged(); };
  $("checkTerms").oninput=restart;
  $("checkRemove").onclick=()=>{
    clear();
    $("checkFile").value=$("checkPaste").value="";
    rosterChanged();
  };
  $("checkRoster").onclick=()=>run(async ({signal})=>{
    rosterChanged();
    const file=$("checkFile").files[0];
    check(!file || file.size<=1024**2,"名簿は1 MiB以内で指定してください。");
    const data=file?await file.arrayBuffer():$("checkPaste").value;
    signal.throwIfAborted();
    try {
      const parsed=parseRoster(data);
      check(parsed.rows.some(p=>p.name),"氏名のある名簿を指定してください。");
      rows=parsed.rows;
      $("checkEncoding").textContent=parsed.encoding+" ・ "+rows.length+"人（氏名のある行だけ照合）";
      for (const r of rows) {
        const row=document.createElement("li");
        row.textContent=r.id+"　"+(r.name||"氏名なし");
        $("checkNames").append(row);
      }
      needsRoster=false;
    } catch(err) {
      if (err instanceof RosterError) check(false,err.message);
      throw err;
    }
  });
  function button(label,action) {
    const b=document.createElement("button");
    b.textContent=label;
    b.onclick=action;
    return b;
  }
  function list() {
    const pending=items().filter(x=>decision(x,masks(x.page))==="未判断").length;
    const done=pages.filter(p=>p.ocr).length;
    $("checkCount").textContent=(items().length?"候補 "+items().length+"件 ・ 未判断 "+pending+"件。":
      "候補は見つかりませんでした。画像や読み取れない文字も確認してください。")+
      " 画像検査 "+done+" / "+pages.length+"ページ。"+
      (blocked()?"未判断の候補と、未検査・失敗したページを確認してください。":"見落としがないか原稿も確認してください。");
    const nodes=[];
    for (const p of pages) {
      const box=document.createElement("section");
      const state=p.failed?"読取失敗":p.ocr?"画像も検査":p.text?(p.empty?"文字層のみ（文字なし）":"文字層のみ"):"未検査";
      box.append(button(p.no+"ページ ・ "+state+(p.visual?" ・ 目視済み":""),()=>inspect(p)));
      for(const item of p.items) {
        box.append(button(decision(item,masks(p.no))+" ・ "+item.reason+" ・ "+item.text.slice(0,60),()=>inspect(p,item)));
      }
      nodes.push(box);
    }
    $("checkPages").replaceChildren(...nodes);
    refresh();
  }
  $("findText").onclick=()=>run(async ({pdf,signal})=>{
    check(!needsRoster,"先に名簿を読み込むか、名簿を消してください。");
    terms=termsFor($("checkTerms").value,rows);
    active=true; dirty=false;
    closeDetail();
    pages=Array.from({length:pdf.numPages},(_,i)=>({no:i+1,items:[],layer:[]}));
    $("checkStart").value=1;
    $("findScan").disabled=false;
    $("checkActive").hidden=false;
    $("checkInfo").textContent="文書情報は未確認です。";
    try {
      const {fromTextItems,matchTerms}=await import("../tools/layout.mjs");
      const meta=await pdf.getMetadata().catch(()=>null);
      signal.throwIfAborted();
      if(meta) $("checkInfo").textContent="元の文書情報　作成者 "+(meta.info.Author?"あり":"なし")+
        " ／ 件名 "+(meta.info.Subject?"あり":"なし")+"。新しい画像PDFには引き継ぎません。";
      for(const p of pages) {
        signal.throwIfAborted();
        say("文字層を確認中 "+p.no+" / "+pages.length);
        let page;
        try {
          page=await pdf.getPage(p.no);
          const content=await page.getTextContent();
          signal.throwIfAborted();
          const spans=fromTextItems(content,page.getViewport({scale:1}),p.no);
          p.layer=matchTerms(spans,terms);
          p.items=combine(p.layer);
          p.empty=!spans.length; p.text=true;
        } catch(e) {
          signal.throwIfAborted();
          p.failed=true;
        } finally { page?.cleanup(); }
      }
      say("文字層の検査が終わりました。画像の文字は別に確認してください。");
    } finally { if(active) list(); }
  });

  $("findScan").onclick=()=>run(async ({pdf,signal})=>{
    const first=$("checkStart").valueAsNumber;
    check(Number.isInteger(first)&&first>=1&&first<=pages.length,"開始ページを確認してください。");
    const batch=pages.slice(first-1,first+9);
    closeDetail();
    let current=batch[0];
    const worker=new AbortController(),stop=()=>worker.abort();
    signal.addEventListener("abort",stop,{once:true});
    try {
      say("日本語OCRの準備中です…");
      const {parseTsv,matchTerms}=await import("../tools/layout.mjs");
      signal.throwIfAborted();
      const recognize=await startOCR(worker.signal,false);
      for (const p of batch) {
        current=p;
        signal.throwIfAborted();
        say("画像を確認中 "+p.no+" / "+pages.length);
        const page=await pdf.getPage(p.no);
        const canvas=document.createElement("canvas");
        try {
          await render(page,180,canvas,6000000,signal);
          const jpeg=await encode(canvas,"image/jpeg",.94);
          const tsv=await recognize(jpeg,"layout");
          signal.throwIfAborted();
          const spans=parseTsv(tsv,{width:canvas.width,height:canvas.height,page:p.no});
          p.items=combine([...p.layer,...matchTerms(spans,terms)]);
          p.ocr=true; p.failed=!p.text; p.visual=false;
        } finally {
          page.cleanup();
          canvas.width=canvas.height=0;
        }
      }
      $("checkStart").value=Math.min(pages.length,batch.at(-1).no+1);
      say("画像検査が終わりました。読み取り漏れがないか原稿も確認してください。");
    } catch(e) {
      current.failed=true; current.visual=false;
      signal.throwIfAborted();
      say("画像を読み取れませんでした。再試行するか目視で確認してください。");
    } finally {
      stop();
      signal.removeEventListener("abort",stop);
      if(active) list();
    }
  });

  function drawPreview() {
    const {item}=selected;
    const view=$("checkView"), context=view.getContext("2d");
    const original=$("canvas");
    if (!view.width) {
      const scale=Math.min(1,1600/Math.max(original.width,original.height));
      view.width=Math.max(1,Math.round(original.width*scale));
      view.height=Math.max(1,Math.round(original.height*scale));
    }
    const w=view.width,h=view.height;
    context.drawImage(original,0,0,w,h);
    if (!item?.box) return;
    const [x,y,x2,y2]=fields.map(input=>input.valueAsNumber/100);
    $("checkAccept").disabled=fields.some(input=>!input.checkValidity()||!Number.isFinite(input.valueAsNumber)) || x>=x2 || y>=y2;
    if ($("checkAccept").disabled) return;
    context.lineWidth=Math.max(2,w/350);
    context.strokeStyle="#155bbd";
    context.strokeRect(x*w,y*h,(x2-x)*w,(y2-y)*h);
  }
  for(const field of fields) field.oninput=drawPreview;
  function inspect(p,item) {
    return run(async ({pdf,signal})=>{
      closeDetail();
      await show(pdf,p.no-1,signal);
      signal.throwIfAborted();
      selected={p,item};
      $("checkHeading").textContent=p.no+"ページ"+(item?" ・ "+item.reason+" ・ "+item.text.slice(0,100):"");
      $("checkActions").hidden=!item;
      $("checkVisual").hidden=!!item;
      const box=item?.box;
      $("checkEdges").hidden=!box;
      $("checkUnknown").hidden=!!box;
      $("checkDetail").hidden=false;
      if (box) {
        const edges=[box.x,box.y,box.x+box.w,box.y+box.h];
        fields.forEach((input,i)=>{
          const sign=i<2?-1:1;
          input.value=Math.max(0,Math.min(100,(sign*Math.ceil(sign*edges[i]*1000)+sign*2)/10));
        });
      }
      drawPreview();
      const view=$("checkView");
      view.parentElement.scrollTo(
        (box?box.x+box.w/2:.5)*view.clientWidth-view.parentElement.clientWidth/2,
        (box?box.y+box.h/2:0)*view.clientHeight-view.parentElement.clientHeight/2
      );
      $("checkHeading").scrollIntoView({block:"start"});
    },true,false);
  }
  function finishDecision() {
    closeDetail();
    list();
    $("checkCount").scrollIntoView({block:"nearest"});
  }
  $("checkVisual").onclick=()=>{
    clear();
    selected.p.visual=true;
    finishDecision();
  };
  $("checkSkip").onclick=()=>{
    clear();
    selected.item.excluded=true;
    finishDecision();
  };
  $("checkAccept").onclick=()=>{
    const {item,p}=selected;
    if (!item.box || getIndex()!==p.no-1) return;
    const [x,y,endX,endY]=fields.map(input=>input.valueAsNumber/100);
    const mask=blackBox({x,y,endX,endY},getSize());
    closeDetail();
    manual=item;
    append(mask);
    finishDecision();
  };
  $("checkHand").onclick=()=>{
    clear();
    const {item}=selected;
    closeDetail();
    manual=item;
    document.querySelector('#palette [value="black"]').click();
    $("canvas").scrollIntoView({block:"center"});
    say("このページで候補を囲んでください。次に追加する黒枠をこの候補に対応付けます。");
  };
  $("checkExit").onclick=()=>{
    if (blocked() && !window.confirm("未判断の候補や未確認のページがあります。確認を中断して手動に戻しますか？")) return;
    clear();
    reset(getMarks().length);
    refresh();
    say("配布前チェックを終了しました。隠し忘れがないか全ページを確認してください。");
  };
  function added(mask) {
    if (manual && mask.kind==="black" && manual.page===getIndex()+1) {
      manual.mask={...mask};
      manual.excluded=false;
      manual=null;
    }
  }
  function sync() {
    if (!active || dirty) return;
    closeDetail();
    list();
  }
  window.addEventListener("pagehide",()=>reset());
  return {reset,sync,added,blocked};
}
