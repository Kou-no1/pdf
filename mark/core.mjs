import {drawStamp} from "./stamps.mjs";

// Store fractional coordinates relative to the rendered, rotated crop box.
export function draw(ctx, marks, pageWidth) {
  const {width:w,height:h}=ctx.canvas;
  const unit=w/pageWidth;
  ctx.save();
  ctx.lineCap="round";
  ctx.lineJoin="round";
  ctx.strokeStyle=ctx.fillStyle="#df1832";
  ctx.lineWidth=Math.max(2,2*unit);
  for (const m of marks) {
    if (m.kind==="black") continue;
    const x=m.x*w, y=m.y*h, dx=(m.endX-m.x)*w, dy=(m.endY-m.y)*h;
    if (m.kind==="stamp")drawStamp(ctx,m,x,y,dx,dy);
    else if (m.kind==="ink" || m.kind==="rect") {
      ctx.save();
      ctx.strokeStyle=ctx.fillStyle=m.color;
      ctx.lineWidth=m.penWidth*unit;
      if(m.kind==="rect")ctx.strokeRect(x,y,dx,dy);
      else if(m.points.length===1) {
        ctx.beginPath();
        ctx.arc(x,y,ctx.lineWidth/2,0,Math.PI*2);
        ctx.fill();
      } else {
        ctx.beginPath();
        for(const [i,p] of m.points.entries()) {
          if(i===0)ctx.moveTo(p.x*w,p.y*h);
          else ctx.lineTo(p.x*w,p.y*h);
        }
        ctx.stroke();
      }
      ctx.restore();
    } else if (m.kind==="text") {
      ctx.font="bold "+m.size*unit+"px sans-serif";
      ctx.textBaseline="top";
      ctx.fillText(m.text,x,y);
    } else if (m.kind==="highlight") {
      ctx.save();
      ctx.globalCompositeOperation="multiply";
      ctx.fillStyle="#ffeb66";
      ctx.fillRect(x,y,dx,dy);
      ctx.restore();
    } else if (m.kind==="circle") {
      ctx.beginPath();
      ctx.ellipse(x+dx/2,y+dy/2,Math.abs(dx/2),Math.abs(dy/2),0,0,Math.PI*2);
      ctx.stroke();
    } else if (m.kind==="arrow") {
      const length=Math.min(Math.hypot(dx,dy)*.4,12*unit);
      const angle=Math.atan2(dy,dx);
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.lineTo(x+dx,y+dy);
      for (const a of [angle-.5,angle+.5]) {
        ctx.moveTo(x+dx,y+dy);
        ctx.lineTo(x+dx-length*Math.cos(a),y+dy-length*Math.sin(a));
      }
      ctx.stroke();
    }
  }
  // Overwrite whole pixels last. No transparency or original content underneath.
  ctx.resetTransform();
  ctx.fillStyle="#000";
  ctx.globalAlpha=1;
  ctx.globalCompositeOperation="source-over";
  for (const m of marks.filter(m=>m.kind==="black")) {
    const left=Math.floor(Math.min(m.x,m.endX)*w), top=Math.floor(Math.min(m.y,m.endY)*h);
    ctx.fillRect(left,top,Math.ceil(Math.max(m.x,m.endX)*w)-left,Math.ceil(Math.max(m.y,m.endY)*h)-top);
  }
  ctx.restore();
}

// Expand in physical units first; retain fractional edges until rasterisation.
export function blackBox(box, size, margin=0) {
  const {x,y,endX,endY}=box, {width,height}=size;
  if (![x,y,endX,endY,width,height,margin].every(Number.isFinite) ||
      width<=0 || height<=0 || margin<0 || margin>5 || x===endX || y===endY)
    throw new RangeError("黒塗りの範囲を確認してください。");
  const dx=margin*72/25.4/width, dy=margin*72/25.4/height;
  const result={...box,kind:"black",
    x:Math.max(0,Math.min(x,endX)-dx),y:Math.max(0,Math.min(y,endY)-dy),
    endX:Math.min(1,Math.max(x,endX)+dx),endY:Math.min(1,Math.max(y,endY)+dy)};
  if (result.x>=result.endX || result.y>=result.endY) throw new RangeError();
  return result;
}

export function sameSheet(a,b) {
  return a.rotation===b.rotation && Math.abs(a.width-b.width)<=.5 &&
    Math.abs(a.height-b.height)<=.5;
}

export function discardCopies(pages,batch) {
  return pages.map(page=>page.filter(mark=>mark.batch!==batch));
}
