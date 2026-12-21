export const counts = {one:1,two:2,four:4};
export function sheet(layout,w,h) {
  if (layout==="two") return [1190.55,841.89];
  if (layout==="four") return [595.28,841.89];
  return [w,h];
}

// PDF coordinates start at the lower left. Read slots from the upper left.
export function slot(layout,index,W,H,w,h,numbered) {
  const cols = layout==="one" ? 1 : 2;
  const rows = counts[layout]/cols;
  const footer = numbered ? Math.min(25,H*.2) : 0;
  const gap = layout==="one" ? 0 : 10;
  const cw = W/cols, ch = (H-footer)/rows;
  const scale = Math.min((cw-gap*2)/w,(ch-gap*2)/h);
  const width = w*scale, height = h*scale;
  return {x:index%cols*cw+(cw-width)/2,
    y:H-(Math.floor(index/cols)+1)*ch+(ch-height)/2,width,height};
}

export function placement(box,rotation) {
  const {x,y,width:w,height:h} = box;
  switch ((rotation%360+360)%360) {
    case 0: return {x,y,width:w,height:h};
    case 90: return {x,y:y+h,width:h,height:w};
    case 180: return {x:x+w,y:y+h,width:w,height:h};
    case 270: return {x:x+w,y,width:h,height:w};
    default: throw Error();
  }
}
