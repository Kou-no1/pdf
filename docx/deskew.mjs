// Find the rotation that concentrates ink into horizontal rows (or columns).
// Ignore weak evidence to avoid rotating sparse pages and photographs.
export function correction({width,height,data},vertical=false) {
  const points=[];
  const step=Math.max(1,Math.floor(Math.max(width,height)/800));
  for (let y=0;y<height;y+=step) {
    for (let x=0;x<width;x+=step) {
      const i=4*(y*width+x);
      if (data[i]+data[i+1]+data[i+2]<390) {
        points.push(vertical ? -y : x, vertical ? x : y);
      }
    }
  }
  if (points.length<240 || points.length*step*step>width*height*.7) return 0;
  const bins=new Uint32Array(2*(width+height));
  function score(angle) {
    const slope=Math.tan(angle*Math.PI/180);
    bins.fill(0);
    let total=0;
    for (let i=0;i<points.length;i+=2) {
      const j=Math.round((points[i+1]+points[i]*slope)/step)+width+height;
      total+=2*bins[j]+1;
      bins[j]++;
    }
    return total;
  }
  const original=score(0);
  let best=original, result=0;
  for (let n=-20;n<=20;n++) {
    const value=score(n/4);
    if (value>best) { best=value; result=n/4; }
  }
  return best>original*1.08 ? result : 0;
}

export function straighten(canvas, vertical=false) {
  const {width:w,height:h}=canvas;
  const small=document.createElement("canvas");
  const scale=Math.min(1,1000/Math.max(w,h));
  small.width=Math.max(1,Math.round(w*scale));
  small.height=Math.max(1,Math.round(h*scale));
  const ctx=small.getContext("2d");
  ctx.drawImage(canvas,0,0,small.width,small.height);
  const angle=correction(ctx.getImageData(0,0,small.width,small.height),vertical);
  if (!angle) return 0;
  const a=angle*Math.PI/180;
  const rotated=document.createElement("canvas");
  rotated.width=Math.ceil(w*Math.cos(a)+h*Math.abs(Math.sin(a)));
  rotated.height=Math.ceil(h*Math.cos(a)+w*Math.abs(Math.sin(a)));
  const out=rotated.getContext("2d");
  out.fillStyle="white";
  out.fillRect(0,0,rotated.width,rotated.height);
  out.translate(rotated.width/2,rotated.height/2);
  out.rotate(a);
  out.drawImage(canvas,-w/2,-h/2);
  canvas.width=rotated.width;
  canvas.height=rotated.height;
  canvas.getContext("2d").drawImage(rotated,0,0);
  rotated.width=rotated.height=0;
  return angle;
}
