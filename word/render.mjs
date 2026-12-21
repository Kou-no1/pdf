// Read OOXML as data. Never insert XML into the page or resolve remote URLs.
const all=(node,name)=>Array.from(node.getElementsByTagNameNS("*",name));
const first=(node,name)=>node?.getElementsByTagNameNS("*",name)[0];
const attr=(node,key)=>Array.from(node?.attributes||[]).find(a=>a.localName===key)?.value;
const value=(node,name)=>attr(first(node,name),"val");
const children=(node,name)=>Array.from(node.children).filter(child=>child.localName===name);
export class DocumentError extends Error {}

async function unpack(entry,limit) {
  if (!entry) throw new DocumentError("文書の構造を確認してください。");
  return new Promise((resolve,reject)=>{
    const parts=[];
    let size=0;
    const stream=entry.internalStream("uint8array");
    stream.on("data",bytes=>{
      size+=bytes.length;
      if (size>limit) {
        stream.pause();
        reject(new DocumentError("展開後のデータが大きすぎます。"));
      } else parts.push(bytes);
    }).on("error",reject).on("end",()=>resolve(new Blob(parts))).resume();
  });
}
async function parse(entry) {
  const text=await (await unpack(entry,8*1024**2)).text();
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new DocumentError("未対応のXML形式です。");
  const xml=new DOMParser().parseFromString(text,"application/xml");
  if (first(xml,"parsererror")) throw new DocumentError("文書を解析できませんでした。");
  return xml;
}

export async function convert(file,budget,signal,progress) {
  const zip=await window.JSZip.loadAsync(await file.arrayBuffer());
  const body=first(await parse(zip.file("word/document.xml")),"body");
  if (!body) throw new DocumentError("Word本文がありません。");
  if (["del","moveFrom","vanish","webHidden"].some(name=>first(body,name))) throw new DocumentError("非表示文字や変更履歴を取り除いたコピーを選んでください。");
  const media=new Map();
  const rels=zip.file("word/_rels/document.xml.rels");
  if (rels) {
    for (const rel of all(await parse(rels),"Relationship")) {
      if (attr(rel,"TargetMode")==="External") continue;
      const path=attr(rel,"Target")?.replace(/^\/word\//,"");
      if (/^media\/[^/\\]+[.](png|jpe?g)$/i.test(path)) media.set(attr(rel,"Id"),zip.file("word/"+path));
    }
  }
  const section=first(body,"sectPr");
  const size=first(section,"pgSz"), margins=first(section,"pgMar");
  const pt=(node,key,fallback)=>attr(node,key)==null?fallback:Number(attr(node,key))/20;
  const w=pt(size,"w",595.28),h=pt(size,"h",841.89);
  const left=pt(margins,"left",52),right=w-pt(margins,"right",52);
  const top=pt(margins,"top",52),bottom=h-pt(margins,"bottom",52);
  if (!(w>=100 && h>=100 && w<=1800 && h<=1800 && left>=0 && top>=0 &&
        right<=w && bottom<=h && right-left>=50 && bottom-top>=50))
    throw new DocumentError("この用紙サイズや余白には対応していません。");
  const pdf=await window.PDFLib.PDFDocument.create();
  const canvas=document.createElement("canvas");
  const scale=Math.min(2.5,Math.sqrt(5500000/(w*h)));
  canvas.width=Math.ceil(w*scale);
  canvas.height=Math.ceil(h*scale);
  const ctx=canvas.getContext("2d",{alpha:false});
  ctx.scale(scale,scale);
  ctx.textBaseline="top";
  const previews=[];
  let y=top,dirty=false,skipped=false,content=false;
  function reset() {
    ctx.fillStyle="white";
    ctx.fillRect(0,0,w+1,h+1);
    ctx.fillStyle="black";
    y=top;
    dirty=false;
  }
  reset();
  async function flush() {
    signal.throwIfAborted();
    if (++budget.pages>100) throw new DocumentError("合計100ページまでです。");
    progress(previews.length+1);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.94));
    budget.bytes+=blob.size;
    if (budget.bytes>80*1024**2) throw new DocumentError("出力が大きすぎます。文書を分けてください。");
    previews.push(blob);
    const jpg=await pdf.embedJpg(await blob.arrayBuffer());
    pdf.addPage([w,h]).drawImage(jpg,{x:0,y:0,width:w,height:h});
    reset();
  }
  async function space(height) {
    if (dirty && y+height>bottom) await flush();
  }
  async function picture(blip,extent) {
    const entry=media.get(attr(blip,"embed"));
    if (!entry) { skipped=true; return; }
    const bytes=await unpack(entry,15*1024**2);
    const signature=new Uint8Array(await bytes.slice(0,4).arrayBuffer());
    if (!(signature[0]===255 && signature[1]===216 || signature.join()==="137,80,78,71")) {
      skipped=true; return;
    }
    const url=URL.createObjectURL(bytes);
    try {
      const img=new Image();
      img.src=url;
      await img.decode();
      const width=Number(attr(extent,"cx"))/12700||img.width*.75;
      const height=Number(attr(extent,"cy"))/12700||img.height*.75;
      const k=Math.min(1,(right-left)/width,(bottom-top)/height);
      await space(height*k);
      ctx.drawImage(img,left,y,width*k,height*k);
      y+=height*k;
      dirty=content=true;
    } finally { URL.revokeObjectURL(url); }
  }
  async function paragraph(p) {
    const align=value(p,"jc");
    if (first(p,"pageBreakBefore") && dirty && value(p,"pageBreakBefore")!=="0") await flush();
    let chars=[],length=0,height=0;
    async function line(force=false) {
      if (!chars.length && !force) return;
      const advance=height||15;
      await space(advance);
      let x=left+(align==="center" ? .5:align==="right"?1:0)*(right-left-length);
      for (const ch of chars) {
        ctx.font=ch.font;
        ctx.fillStyle=ch.color;
        ctx.fillText(ch.text,x,y);
        x+=ch.width;
      }
      dirty=true;
      y+=advance;
      chars=[];length=height=0;
    }
    for (const r of all(p,"r")) {
      if (first(r,"vanish") || r.closest("del")) continue;
      const props=first(r,"rPr");
      const fontSize=Math.min(96,Math.max(5,Number(value(props,"sz"))/2||11));
      const font=(first(props,"b")?"bold ":"")+fontSize+'px "Yu Mincho","Noto Serif CJK JP",serif';
      const rgb=value(props,"color");
      const color=/^[0-9a-f]{6}$/i.test(rgb)?"#"+rgb:"#111";
      for (const node of r.children) {
        if (node.localName==="br" || node.localName==="cr") {
          const page=attr(node,"type")==="page";
          await line(!page);
          if (page) await flush();
        } else if (node.localName==="drawing") {
          await line();
          await picture(first(node,"blip"),first(node,"extent"));
        } else if (node.localName==="t" || node.localName==="tab") {
          for (const text of node.localName==="tab"?"    ":node.textContent) {
            ctx.font=font;
            const width=ctx.measureText(text).width;
            if (length+width>right-left) await line();
            chars.push({text,width,font,color});
            height=Math.max(height,fontSize*1.4);
            length+=width;
            if (text.trim()) content=true;
          }
        }
      }
    }
    await line(!p.textContent && !first(p,"drawing"));
    y+=3;
  }
  async function table(tbl) {
    for (const row of children(tbl,"tr")) {
      const cells=children(row,"tc");
      if (!cells.length) continue;
      const width=(right-left)/cells.length;
      if (width<15) throw new DocumentError("表の列数が多すぎます。");
      ctx.font="10px sans-serif";
      const groups=cells.map(cell=>{
        if (first(cell,"drawing")) skipped=true;
        const output=[""];
        for (const ch of all(cell,"t").map(n=>n.textContent).join("")) {
          if (ctx.measureText(output.at(-1)+ch).width>width-6) output.push("");
          output[output.length-1]+=ch;
        }
        return output;
      });
      const height=Math.max(...groups.map(g=>g.length))*14+8;
      if (height>bottom-top) throw new DocumentError("表の行が用紙に収まりません。");
      await space(height);
      ctx.fillStyle="#111";
      groups.forEach((lines,i)=>{
        const x=left+i*width;
        ctx.strokeRect(x,y,width,height);
        lines.forEach((text,j)=>ctx.fillText(text,x+3,y+4+j*14));
      });
      dirty=content=true;
      y+=height;
    }
    y+=6;
  }
  for (const node of body.children) {
    signal.throwIfAborted();
    if (node.localName==="p") await paragraph(node);
    else if (node.localName==="tbl") await table(node);
    else if (node.localName!=="sectPr") skipped=true;
  }
  if (!content) throw new DocumentError("変換できる本文や画像がありません。");
  if (dirty) await flush();
  canvas.width=canvas.height=0;
  return {bytes:await pdf.save(),previews,skipped};
}
