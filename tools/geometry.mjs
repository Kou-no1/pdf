export function normalizeBox(x,y,endX,endY) {
  if (![x,y,endX,endY].every(Number.isFinite)) return null;
  const limit=n=>Math.min(1,Math.max(0,n));
  const [x0,x1]=[x,endX].map(limit).sort((a,b)=>a-b);
  const [y0,y1]=[y,endY].map(limit).sort((a,b)=>a-b);
  return x1>x0 && y1>y0 ? {x:x0,y:y0,w:x1-x0,h:y1-y0}:null;
}
export function pixelRect(box,w,h) {
  const x=Math.floor(box.x*w), y=Math.floor(box.y*h);
  return {x,y,w:Math.min(w,Math.ceil((box.x+box.w)*w))-x,
    h:Math.min(h,Math.ceil((box.y+box.h)*h))-y};
}
export function mapCorners({x,y,w,h},transform) {
  const corners=[[x,y],[x+w,y],[x,y+h],[x+w,y+h]].map(([a,b])=>transform(a,b));
  const xs=corners.map(c=>c[0]), ys=corners.map(c=>c[1]);
  return normalizeBox(Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys));
}
