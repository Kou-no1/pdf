export function chunks(items, step) {
  if (!Number.isInteger(step) || step<1 || step>items.length) throw Error("分割するページ数を確認してください。");
  const groups=[];
  for(let i=0;i<items.length;i+=step) groups.push(items.slice(i,i+step));
  return groups;
}

export function change(items, action, index) {
  if(action==="rotate") return items.map(p=>p.selected ? {...p,turn:(p.turn+90)%360} : p);
  if(action==="remove") {
    const kept=items.filter(p=>!p.selected);
    if(!kept.length) throw Error("1ページ以上残してください。");
    return kept;
  }
  const to=index+(action==="prev"?-1:1);
  const copy=items.slice();
  if(copy[to] && copy[index]) [copy[index],copy[to]]=[copy[to],copy[index]];
  return copy;
}

// Copy original pages once per output, preserving vector text and page sizes.
export async function documentBytes(lib, source, items, fit=false) {
  const out=await lib.PDFDocument.create();
  if(source) {
    const copies=await out.copyPages(source,items.map(p=>p.id));
    copies.forEach((page,i)=>{
      page.setRotation(lib.degrees((page.getRotation().angle+items[i].turn+360)%360));
      out.addPage(page);
    });
  } else {
    for(const item of items) {
      const img=await out.embedJpg(item.bytes);
      const sideways=item.turn%180!==0;
      const w=sideways?img.height:img.width, h=sideways?img.width:img.height;
      const [W,H]=fit?[w*.75,h*.75]:w>h?[841.89,595.28]:[595.28,841.89];
      const k=Math.min(W/w,H/h);
      const x=(W-w*k)/2, y=(H-h*k)/2;
      const [dx,dy]=[[0,0],[0,h*k],[w*k,h*k],[w*k,0]][item.turn/90];
      out.addPage([W,H]).drawImage(img,{x:x+dx,y:y+dy,width:img.width*k,height:img.height*k,rotate:lib.degrees(-item.turn)});
    }
  }
  return out.save();
}
