// Persistent annotations are immutable. History stores only one change per step.
export function history(items) {
  let past=[],future=[];
  function patch(step,reverse) {
    const m=reverse?step.before:step.after;
    const slot=items.findIndex(a=>a.uid===step.uid);
    if(slot>=0) items.splice(slot,1);
    if(m) items.splice(slot>=0?slot:Math.min(items.length,step.slot),0,m);
  }
  return {
    get canUndo(){return past.length>0},
    get canRedo(){return future.length>0},
    put(mark,uid=mark.uid) {
      const slot=items.findIndex(m=>m.uid===uid);
      if(slot<0 && !mark)return;
      const step={before:items[slot],after:mark,uid,slot:slot<0?items.length:slot};
      patch(step,false);
      past.push(step);
      if(past.length>30)past.shift();
      future=[];
    },
    undo(){if(past.length){const step=past.pop(); patch(step,true); future.push(step);}},
    redo(){if(future.length){const step=future.pop(); patch(step,false); past.push(step);}},
    discard(batch) {
      for(let i=items.length-1;i>=0;i--)if(items[i].batch===batch)items.splice(i,1);
      const keep=s=>s.before?.batch!==batch && s.after?.batch!==batch;
      past=past.filter(keep); future=future.filter(keep);
    }
  };
}

export function pushPoint(points,p,box,prior) {
  const last=points.at(-1);
  if (last && Math.hypot((last.x-p.x)*box.width,(last.y-p.y)*box.height)<1)return true;
  if(points.length>=4096 || prior+points.length>=100000)return false;
  points.push(p);
  return true;
}

export function bounds(m) {
  if(m.points) {
    const xs=m.points.map(p=>p.x),ys=m.points.map(p=>p.y);
    return {x:Math.min(...xs),y:Math.min(...ys),endX:Math.max(...xs),endY:Math.max(...ys)};
  }
  return {x:Math.min(m.x,m.endX),y:Math.min(m.y,m.endY),endX:Math.max(m.x,m.endX),endY:Math.max(m.y,m.endY)};
}
export function move(m,dx,dy) {
  const b=bounds(m);
  dx=Math.max(-b.x,Math.min(dx,1-b.endX));
  dy=Math.max(-b.y,Math.min(dy,1-b.endY));
  const moved={...m,x:m.x+dx,y:m.y+dy,endX:m.endX+dx,endY:m.endY+dy};
  if(m.points)moved.points=m.points.map(p=>({x:p.x+dx,y:p.y+dy}));
  return moved;
}

function distance(a,b,p,size) {
  const u=(b.x-a.x)*size.width,v=(b.y-a.y)*size.height;
  const x=(p.x-a.x)*size.width,y=(p.y-a.y)*size.height;
  const k=Math.max(0,Math.min(1,(x*u+y*v)/(u*u+v*v||1)));
  return Math.hypot(x-k*u,y-k*v);
}

export function hit(items,p,size) {
  for(let i=items.length-1;i>=0;i--){
    const m=items[i];
    if(m.kind==="black")continue;
    const pad=Math.max(6,(m.penWidth||2)*size.width/size.ptWidth/2);
    if(m.points) {
      if(m.points.some((a,j)=>distance(a,m.points[j+1]||a,p,size)<=pad))return m;
      continue;
    }
    if(m.kind==="arrow") {
      if(distance(m,{x:m.endX,y:m.endY},p,size)<=pad)return m;
      continue;
    }
    const b=bounds(m);
    const l=(p.x-b.x)*size.width,r=(b.endX-p.x)*size.width;
    const t=(p.y-b.y)*size.height,d=(b.endY-p.y)*size.height;
    const edge=Math.min(l,r,t,d);
    if(edge < -pad)continue;
    if(m.kind==="rect" && edge>pad)continue;
    if(m.kind==="circle") {
      const rx=(l+r)/2,ry=(t+d)/2;
      const radius=Math.hypot((l-r)/(2*rx),(t-d)/(2*ry));
      if(Math.abs(radius-1)*Math.min(rx,ry)>pad)continue;
    }
    return m;
  }
}
