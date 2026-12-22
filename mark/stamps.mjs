// Only committed strokes belong to a document. Never cache a reusable signature.
export function localDate(now=new Date()) {
  return [now.getFullYear(),now.getMonth()+1,now.getDate()]
    .map((n,i)=>String(n).padStart(i?2:4,"0")).join("-");
}
export function fitStamp(m,size,sheet) {
  const ratio=m.stamp==="date"?4:m.stamp==="sign"?3:m.label.length===2?1:2;
  if(!Number.isFinite(size)||size<18||size>240||size>sheet.width||size/ratio>sheet.height)
    throw new Error("幅は用紙に収まる18〜240 ptで指定してください。");
  const w=size/sheet.width,h=size/ratio/sheet.height;
  const x=Math.max(0,Math.min(m.x,1-w)), y=Math.max(0,Math.min(m.y,1-h));
  return {...m,x,y,size,endX:x+w,endY:y+h};
}
export function stampMark({stamp,date,lines,size,x,y},sheet) {
  const fixed=["確認","見ました","再提出"];
  if(stamp==="date") {
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date) || localDate(new Date(date+"T12:00:00"))!==date)
      throw new Error("正しい日付を指定してください。");
  } else if(stamp==="sign") {
    if(!lines.some(line=>line.length>1))throw new Error("サインを描いてから置いてください。");
  } else if(!fixed.includes(stamp))throw new Error("確認印を選んでください。");
  const label=stamp==="date"?date.replaceAll("-","/"):stamp==="sign"?"手書きサイン":stamp;
  const mark={kind:"stamp",stamp,x,y,label};
  if(stamp==="sign")mark.lines=lines.map(line=>line.map(p=>({...p})));
  return fitStamp(mark,size,sheet);
}

function drawLines(ctx,lines,x,y,w,h) {
  ctx.save();
  ctx.strokeStyle="#153353";
  ctx.lineWidth=Math.max(1,w*.009);
  ctx.lineCap=ctx.lineJoin="round";
  for(const line of lines) {
    ctx.beginPath();
    for(const p of line)ctx.lineTo(x+p.x*w,y+p.y*h);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawStamp(ctx,m,x,y,w,h) {
  if(m.stamp==="sign") {
    const pad=Math.max(1,w*.01);
    drawLines(ctx,m.lines,x+pad,y+pad,w-2*pad,h-2*pad);
    return;
  }
  ctx.save();
  ctx.strokeStyle=ctx.fillStyle="#be2436";
  ctx.lineWidth=Math.max(1,h*.055);
  ctx.beginPath();
  if(m.label==="確認")ctx.ellipse(x+w/2,y+h/2,w*.46,h*.46,0,0,2*Math.PI);
  else ctx.rect(x+h*.04,y+h*.04,w-h*.08,h*.92);
  ctx.stroke();
  ctx.font="bold "+h*(m.label==="確認"?.33:.46)+"px sans-serif";
  ctx.textAlign="center";
  ctx.textBaseline="middle";
  ctx.fillText(m.label,x+w/2,y+h/2,w*.83);
  ctx.restore();
}

export function signaturePad(el,status) {
  const ctx=el.getContext("2d");
  const keyboard="keyboard";
  const center=()=>({x:.5,y:.5});
  let lines=[],draft=[],owner=null,cursor=center(),length=0;
  function redraw() {
    ctx.clearRect(0,0,el.width,el.height);
    drawLines(ctx,[...lines,draft],0,0,el.width,el.height);
    if(document.activeElement===el && (owner===keyboard || owner===null)){
      ctx.save();
      ctx.strokeStyle="#a62647";
      ctx.lineWidth=3;
      ctx.strokeRect(el.width*cursor.x-6,el.height*cursor.y-6,12,12);
      ctx.restore();
    }
  }
  function cancel() {
    draft=[];
    owner=null;
    redraw();
  }
  function commit() {
    if(draft.length>1) {
      lines.push(draft);
      length+=draft.length;
      status.textContent="サイン "+lines.length+"画。紙面に置くと入力欄は空になります。";
    } else status.textContent="点だけの線は使えません。動かして線を描いてください。";
    cancel();
  }
  function add(p) {
    const prev=draft.at(-1);
    if(prev && Math.hypot((prev.x-p.x)*el.clientWidth,(prev.y-p.y)*el.clientHeight)<1)return;
    if(length+draft.length>=4096){
      cancel();
      status.textContent="サインの上限を超えたため最後の線を取り消しました。";
      return;
    }
    draft.push(p);
    redraw();
  }
  const clamp=n=>Math.max(0,Math.min(n,1));
  function point(e) {
    const r=el.getBoundingClientRect();
    return {x:clamp((e.clientX-r.left)/r.width),y:clamp((e.clientY-r.top)/r.height)};
  }
  el.onpointerdown=e=>{
    if(!e.isPrimary){cancel();return;}
    if(owner!==null || e.button!==0)return;
    el.setPointerCapture(e.pointerId);
    owner=e.pointerId;
    add(point(e));
  };
  el.onpointermove=e=>{if(e.pointerId===owner)add(point(e));};
  el.onpointerup=e=>{
    if(owner!==e.pointerId)return;
    add(point(e));
    if(owner===e.pointerId)commit();
  };
  el.onpointercancel=el.onlostpointercapture=e=>{if(owner===e.pointerId)cancel();};
  el.onblur=cancel;
  el.onfocus=redraw;
  el.onkeydown=e=>{
    if(owner!==null && owner!==keyboard)return;
    if(e.key==="Escape"){cancel();return;}
    if(e.key===" " || e.key==="Enter"){
      e.preventDefault();
      if(e.repeat)return;
      if(owner===keyboard)commit();
      else { owner=keyboard;add(cursor);status.textContent="描画中。矢印キーで動かし、スペースキーで線を確定します。"; }
      return;
    }
    const d={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
    if(!d)return;
    e.preventDefault();
    const step=e.shiftKey?20:5;
    cursor={x:clamp(cursor.x+d[0]*step/el.width),y:clamp(cursor.y+d[1]*step/el.height)};
    if(owner===keyboard)add(cursor);
    else redraw();
  };
  function clear(){
    length=0;
    lines=[];
    cursor=center();
    cancel();
    status.textContent="";
  }
  return {clear,read(){
    if(owner!==null)throw new Error("描きかけの線を確定してください。");
    return lines;
  }};
}
