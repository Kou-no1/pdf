export const full=()=>({left:0,top:0,right:100,bottom:100});
export const paper=landscape=>landscape?{w:297,h:210}:{w:210,h:297};
export const label={name:"名前",date:"日付",answer:"解答"};
export const total=sheets=>sheets.reduce((sum,s)=>sum+s.parts.length,0);
export const fits=(part,{w,h})=>part.x>=10 && part.y>=10 && part.x+part.w<=w-10 && part.y+part.h<=h-10;
export const overlaps=(a,b)=>a.x<b.x+b.w && a.y<b.y+b.h && a.x+a.w>b.x && a.y+a.h>b.y;

export function inspect(sheets) {
  const cuts=[],empty=[],cross=[];
  for (const [index,sheet] of sheets.entries()) {
    if (!sheet.parts.length) empty.push(index+1);
    if (sheet.parts.some(p=>!fits(p,paper(sheet.landscape)))) cuts.push(index+1);
    if (sheet.parts.some((p,i)=>sheet.parts.slice(i+1).some(q=>overlaps(p,q)))) cross.push(index+1);
  }
  return {cuts,empty,cross};
}

export function place(part,sheet) {
  const dim=paper(sheet.landscape);
  part.w=Math.max(5,Math.floor(Math.min(part.w,dim.w-20,(dim.h-20)/part.ratio)));
  part.h=part.ratio*part.w;
  for(let y=10;y+part.h<=dim.h-10;y+=5) {
    for(let x=10;x+part.w<=dim.w-10;x+=5) {
      const next={...part,x,y};
      if(sheet.parts.every(other=>!overlaps(next,other))) return next;
    }
  }
  return {...part,x:10,y:10};
}

// Round crops inward and erasures outward. Return pixels, never a PDF page
// or a clipping path around an intact original.
export function region(box,w,h,erase=false) {
  const lo=erase?Math.floor:Math.ceil,hi=erase?Math.ceil:Math.floor;
  const x=lo(w*box.left/100),y=lo(h*box.top/100);
  return {x,y,w:hi(w*box.right/100)-x,h:hi(h*box.bottom/100)-y};
}
export function cutPixels(source,part) {
  const crop=region(part.box,source.width,source.height);
  const result=document.createElement("canvas");
  result.width=crop.w;result.height=crop.h;
  const ctx=result.getContext("2d",{alpha:false});
  // Copy only the selected pixel rectangle. No filtered access to neighboring pixels.
  const pixels=source.getContext("2d").getImageData(crop.x,crop.y,crop.w,crop.h);
  ctx.putImageData(pixels,0,0);
  ctx.fillStyle="white";
  for(const mask of part.masks) {
    const b=region(mask,source.width,source.height,true);
    ctx.fillRect(b.x-crop.x,b.y-crop.y,b.w,b.h);
  }
  return result;
}

export function paintField(ctx,p) {
  const {x,y,w,h}=p;
  ctx.save();
  ctx.fillStyle="white";
  ctx.fillRect(x,y,w,h);
  ctx.lineWidth=.35;
  ctx.strokeStyle=ctx.fillStyle="#111";
  ctx.font=Math.min(4,h*.35)+"px sans-serif";
  ctx.textBaseline="middle";
  if (p.kind==="answer") {
    ctx.strokeRect(x+.2,y+.2,w-.4,h-.4);
  } else {
    ctx.fillText(p.kind==="name"?"名前":"　　年　　　月　　　日",x,y+h*.5,w);
    ctx.beginPath(); ctx.moveTo(x,y+h-.3);ctx.lineTo(x+w,y+h-.3);ctx.stroke();
  }
  ctx.restore();
}
