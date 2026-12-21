export function parsePages(value,total,limit=500){
  if(!Number.isSafeInteger(total)||total<1) throw Error("ページ数が不正です。");
  const s=value.normalize("NFKC").trim().replace(/[、，]/g,",").replace(/[–—−〜～]/g,"-");
  if(!s) throw Error("ページを指定してください。例：1-3, 5");
  const selected=new Set();
  for(const part of s.split(",")){
    const m=part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if(!m) throw Error("ページ指定を確認してください。例：1-3, 5");
    const a=Number(m[1]), b=Number(m[2]??m[1]);
    if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<1||b<a||b>total) throw Error("1〜"+total+"の範囲で指定してください。");
    if(b-a+1>limit)throw Error('1回の変換は'+limit+'ページまでです。');
    for(let n=a;n<=b;n++){selected.add(n);if(selected.size>limit)throw Error('1回の変換は'+limit+'ページまでです。');}
  }
  return [...selected].sort((a,b)=>a-b);
}

export function fitPage(w,h,dpi,maxSide=6000,maxPixels=16000000){
  if(![w,h,dpi,maxSide,maxPixels].every(n=>Number.isFinite(n)&&n>0)) throw Error("用紙サイズが不正です。");
  const wanted=dpi/72;
  const scale=Math.min(wanted,(maxSide-1)/Math.max(w,h),Math.sqrt((maxPixels-2*maxSide-1)/(w*h)));
  if(!Number.isFinite(scale)||scale<=0) throw Error("用紙サイズが大きすぎます。");
  return {scale,width:Math.max(1,Math.ceil(w*scale)),height:Math.max(1,Math.ceil(h*scale)),dpi:Math.round(scale*72),limited:scale<wanted-1e-8};
}

export function cropBounds(data,w,h,pad,threshold=250){
  let left=w,right=-1,top=h,bottom=-1;
  for(let y=0,i=0;y<h;y++){
    for(let x=0;x<w;x++,i+=4){
      const alpha=data[i+3]/255;
      if((255-data[i])*alpha>255-threshold||(255-data[i+1])*alpha>255-threshold||(255-data[i+2])*alpha>255-threshold){
        if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;bottom=y;
      }
    }
  }
  if(right<0)return {x:0,y:0,w,h};
  const p=Math.max(0,Math.round(pad));
  const x=Math.max(0,left-p),y=Math.max(0,top-p);
  return {x,y,w:Math.min(w,right+p+1)-x,h:Math.min(h,bottom+p+1)-y};
}

export function safeBase(name){
  const s=name.replace(/\.pdf$/i,"").replace(/[\\/:*?"<>|\u0000-\u001f]/g,"_").replace(/^[. ]+|[. ]+$/g,"").slice(0,120);
  return !s||/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(s)?"PDF_"+s:s;
}

export function outputName(base,page,total,format){
  return base+"_"+String(page).padStart(Math.max(2,String(total).length),"0")+"."+(format==="jpeg"?"jpg":"png");
}
