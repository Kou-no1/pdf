// Positions use the top left of the rotated, visible page. A location that
// cannot be mapped without clipping remains text-only, never an automatic mask.
function box(points,width,height) {
  const xs=points.map(p=>p[0]/width), ys=points.map(p=>p[1]/height);
  if (!(width>0&&height>0)||[...xs,...ys].some(n=>!Number.isFinite(n)||n<0||n>1)) return null;
  const x=Math.min(...xs), y=Math.min(...ys);
  const w=Math.max(...xs)-x, h=Math.max(...ys)-y;
  return w>0 && h>0 ? {x,y,w,h}:null;
}

export function parseTsv(tsv,{width,height,page}) {
  const result=[];
  for(const row of tsv.split(/\r?\n/)) {
    const cols=row.split("\t");
    if(cols[0]!=="5" || cols.length<12) continue;
    const text=cols.slice(11).join(" ").trim();
    if(!text) continue;
    const [x,y,w,h,confidence]=cols.slice(6,11).map(Number);
    const line=cols.slice(1,5).join(".");
    result.push({page,text,line,source:"ocr",order:result.length,
      confidence:cols[10]!==""&&confidence>=0&&confidence<=100?confidence:null,
      box:w>0&&h>0&&cols.slice(6,10).every(s=>s.trim())?
        box([[x,y],[x+w,y+h]],width,height):null});
  }
  return result;
}

function textBox(item,style,viewport) {
  const [a,b,c,d,e,f]=item.transform;
  const length=Math.hypot(a,b);
  if(viewport.transform?.length!==6) return null;
  const [A,B,C,D,E,F]=viewport.transform;
  // Page text order and direction are kept separate from the axis-aligned
  // preview. Unknown vertical metrics or skew are not guessed.
  if(!length||!item.width||style?.vertical||item.dir==="ttb") return null;
  const ascent=style?.ascent>0?style.ascent:1;
  const descent=style?.descent<0?style.descent:-.25;
  const corners=[];
  for(const u of [0,item.width/length]) for(const v of [descent,ascent]) {
    const x=e+a*u+c*v, y=f+b*u+d*v;
    corners.push([A*x+C*y+E,B*x+D*y+F]);
  }
  return box(corners,viewport.width,viewport.height);
}

export function fromTextItems(content,viewport,page) {
  const spans=[];
  let group=0, prev=null;
  for(const item of content.items) {
    if(!item.str?.trim()) { if(item.hasEOL) prev=null; continue; }
    const coords=item.transform?.length===6 ? textBox(item,content.styles?.[item.fontName],viewport):null;
    if(!prev || prev.hasEOL || !coords || !prev.box || !near(prev.box,coords)) group++;
    const span={page,text:item.str,box:coords,line:String(group),order:spans.length,
      confidence:null,source:"text"};
    spans.push(span);
    prev={box:coords,hasEOL:item.hasEOL};
  }
  return spans;
}

function near(a,b) {
  const gap=Math.max(0,b.x-a.x-a.w,a.x-b.x-b.w);
  const overlap=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y);
  return overlap>Math.min(a.h,b.h)*.45 && gap<=Math.min(a.h,b.h)*.9;
}

function normalize(text) {
  return text.normalize("NFKC").replace(/[‐‑‒–—―−﹣－]/gu,"-").toLowerCase();
}

function union(a,b) {
  if(!a||!b) return null;
  const x=Math.min(a.x,b.x), y=Math.min(a.y,b.y);
  return {x,y,w:Math.max(a.x+a.w,b.x+b.w)-x,h:Math.max(a.y+a.h,b.y+b.h)-y};
}

function searchLine(spans,terms,out) {
  let normalized="";
  const owners=[];
  for(const [i,span] of spans.entries()) {
    const s=normalize(span.text).replace(/\s/gu,"");
    normalized+=s;
    for(let j=0;j<s.length;j++) owners.push(i);
  }
  const ranges=[];
  function add(start,end,reason) {
    if(ranges.length>=5000) throw new RangeError("候補が多すぎます。");
    ranges.push({start:owners[start],end:owners[end-1],reason});
  }
  for(const term of terms) {
    for(let i=normalized.indexOf(term);i>=0;i=normalized.indexOf(term,i+1))
      add(i,i+term.length,"指定語・名簿");
  }
  for(const m of normalized.matchAll(/(?<![\d])0(?:[-()]*\d){9,10}(?![-()]*\d)/g))
    add(m.index,m.index+m[0].length,"電話番号");
  for(const m of normalized.matchAll(/[a-z0-9._%+\-]{1,64}@[a-z0-9\-]{1,63}(?:\.[a-z0-9\-]{1,63})+/g))
    add(m.index,m.index+m[0].length,"メール");
  // Prefer the full original word / PDF text run over estimated glyph widths.
  const grouped=[];
  for(const r of ranges.sort((a,b)=>a.start-b.start)) {
    const last=grouped.at(-1);
    if(last&&r.start<=last.end) {
      last.end=Math.max(last.end,r.end);
      last.reasons.add(r.reason);
    } else grouped.push({...r,reasons:new Set([r.reason])});
  }
  for(const r of grouped) {
    const parts=spans.slice(r.start,r.end+1);
    out.push({page:parts[0].page,text:parts.map(s=>s.text).join(""),
      box:parts.map(s=>s.box).reduce(union),reason:[...r.reasons].join("・")});
  }
}

export function matchTerms(spans,terms=[]) {
  const needles=[...new Set(terms.map(t=>normalize(t).replace(/\s/gu,"")).filter(Boolean))];
  const hits=[];
  let line=[];
  for(const span of spans) {
    const last=line.at(-1);
    if(last&&(span.page!==last.page||span.source!==last.source||span.line!==last.line||
        !span.box||!last.box||!near(last.box,span.box))) {
      searchLine(line,needles,hits);
      line=[];
    }
    line.push(span);
  }
  if(line.length) searchLine(line,needles,hits);
  return hits;
}
