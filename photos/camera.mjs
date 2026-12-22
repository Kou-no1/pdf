import {fresh,full,paint,suggest} from "../scan/core.mjs";

export function size(w,h,maxSide=3000) {
  if(!(w>0&&h>0&&w*h<=25000000)) throw Error("2500万画素以下の画像を選んでください。");
  const factor=Math.min(1,maxSide/Math.max(w,h));
  return {width:Math.max(1,Math.round(w*factor)),height:Math.max(1,Math.round(h*factor))};
}

// Check encoded dimensions as well as the browser's oriented image dimensions.
export async function validatePhoto(file) {
  const head=new Uint8Array(await file.slice(0,24).arrayBuffer());
  if(head.length===24 && [137,80,78,71,13,10,26,10].every((v,i)=>head[i]===v)) {
    const data=new DataView(head.buffer);
    return size(data.getUint32(16),data.getUint32(20));
  }
  if(head[0]===255 && head[1]===216) {
    // Limit header walks on corrupt files with repeated fill bytes.
    let pos=2,segments=0;
    while(pos+9<=file.size && ++segments<=1024) {
      const bytes=new Uint8Array(await file.slice(pos,pos+10).arrayBuffer());
      if(bytes[0]!==255)break;
      const marker=bytes[1],length=bytes[2]*256+bytes[3];
      if(marker===255){pos++;continue;}
      if(marker===218 || marker===217 || length<2)break;
      if(marker>=192 && marker<=207 && ![196,200,204].includes(marker))
        return size(bytes[7]*256+bytes[8],bytes[5]*256+bytes[6]);
      pos+=length+2;
    }
  }
  throw Error("JPEGまたはPNGを選んでください。HEICなどはJPEGかPNGで保存し直してください。");
}

const $=id=>document.getElementById(id);
export async function confirmPhoto(canvas) {
  const dialog=$("adjustPhoto"),form=$("photoOptions"),f=form.elements;
  const thumb=document.createElement("canvas");
  Object.assign(thumb,size(canvas.width,canvas.height,999));
  thumb.getContext("2d",{alpha:false,willReadFrequently:true}).drawImage(canvas,0,0,thumb.width,thumb.height);
  const preview=$("photoPreview");
  const values=()=>({
    angle:f.angle.valueAsNumber, tone:f.tone.value,threshold:f.threshold.valueAsNumber,shadow:f.shadow.valueAsNumber,
    box:Object.fromEntries(Object.keys(full()).map(key=>[key,f[key].valueAsNumber]))
  });
  function update(text="") {
    const opts=values(),b=opts.box;
    const valid=form.checkValidity() && b.right-b.left>=1 && b.bottom-b.top>=1;
    $("addPhoto").disabled=!valid||$("photoBefore").checked;
    $("photoNotice").textContent=valid?text:"角度と枠の位置を確認してください。幅・高さは1%以上にします。";
    if(valid) paint(thumb,preview,$("photoBefore").checked?fresh():opts);
  }
  function fill(auto) {
    const options=auto?suggest(thumb,null,canvas.width*.75):fresh();
    if(!auto) form.reset();
    f.angle.value=options.angle;
    for(const key of Object.keys(full())) f[key].value=options.box[key];
    $("photoBefore").checked=false;
    update(options.proposal?.hold?"四隅の印が切れる可能性や小さい枠のため余白を残しました。":"");
  }
  form.oninput=()=>update();
  $("autoPhoto").onclick=()=>fill(true);
  $("resetPhoto").onclick=()=>fill(false);
  $("cancelPhoto").onclick=()=>dialog.close("cancel");
  form.onsubmit=e=>{ e.preventDefault(); if(!$("addPhoto").disabled) dialog.close("add"); };
  const dismiss=()=>dialog.close("cancel");
  try {
    fill(false);
    dialog.returnValue="";
    addEventListener("pagehide",dismiss);
    await new Promise(resolve=>{
      dialog.addEventListener("close",resolve,{once:true});
      dialog.showModal();
    });
    if(dialog.returnValue!=="add") return null;
    const target=document.createElement("canvas");
    paint(canvas,target,values());
    return target;
  } finally {
    removeEventListener("pagehide",dismiss);
    thumb.width=thumb.height=preview.width=preview.height=0;
    form.oninput=form.onsubmit=$("autoPhoto").onclick=$("resetPhoto").onclick=$("cancelPhoto").onclick=null;
  }
}
