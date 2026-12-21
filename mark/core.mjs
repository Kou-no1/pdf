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
    if (m.kind==="text") {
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
  ctx.fillStyle="#000";
  ctx.globalAlpha=1;
  ctx.globalCompositeOperation="source-over";
  for (const m of marks.filter(m=>m.kind==="black")) {
    const left=Math.floor(Math.min(m.x,m.endX)*w), top=Math.floor(Math.min(m.y,m.endY)*h);
    ctx.fillRect(left,top,Math.ceil(Math.max(m.x,m.endX)*w)-left,Math.ceil(Math.max(m.y,m.endY)*h)-top);
  }
  ctx.restore();
}
