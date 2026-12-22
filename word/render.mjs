// Read OOXML as data. Never insert XML into the page or resolve remote URLs.
import {DocumentError,all,first,attr,children,child,readStyles,checkContent} from "./styles.mjs";
import {wrapEnd,columns,dimensions,chargePixels,chargeBytes} from "./layout.mjs";
export {DocumentError};

async function unpack(entry,limit,budget,signal) {
  if (!entry) throw new DocumentError("文書の構造を確認してください。");
  return new Promise((resolve,reject)=>{
    const parts=[];
    let size=0;
    const stream=entry.internalStream("uint8array");
    stream.on("data",bytes=>{
      try {
        signal.throwIfAborted();
        chargeBytes(budget,bytes.length);
      } catch(e) {
        stream.pause();
        reject(e);
        return;
      }
      size+=bytes.length;
      if (size>limit) {
        stream.pause();
        reject(new DocumentError("展開後のデータが大きすぎます。"));
      } else parts.push(bytes);
    }).on("error",reject).on("end",()=>resolve(new Blob(parts))).resume();
  });
}
async function parse(entry,budget,signal) {
  const text=await (await unpack(entry,8*1024**2,budget,signal)).text();
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new DocumentError("未対応のXML形式です。");
  const xml=new DOMParser().parseFromString(text,"application/xml");
  if (first(xml,"parsererror")) throw new DocumentError("文書を解析できませんでした。");
  return xml;
}

// The renderer draws a single, complete inline image. Never reveal source
// pixels that Word cropped, hid, covered with a mask, or replaced via a link.
function checkDrawing(drawing) {
  const blips=all(drawing,"blip");
  const unsupported=()=>new DocumentError("切り抜き・非表示・加工・重なりのある画像は変換できません。表示部分だけの画像を行内に配置してください。");
  if (blips.length>1 || (blips.length && attr(blips[0],"embed") && attr(blips[0],"link")))
    throw unsupported();
  for (const el of [drawing,...all(drawing,"*")]) {
    if (Array.from(el.attributes).some(a=>a.localName==="hidden" && !/^(?:0|off|false)$/i.test(a.value)))
      throw unsupported();
    const tag=el.localName;
    if (["srcRect","fillRect"].includes(tag) && Array.from(el.attributes).some(a=>
      ["l","t","r","b"].includes(a.localName) && !/^[+-]?0+(?:[.]0+)?%?$/.test(a.value))) throw unsupported();
    if (["anchor","custGeom","tile","grpSp","wgp","mask","svgBlip","imgProps","imageLayer"].includes(tag) ||
        (tag==="prstGeom" && attr(el,"prst")!=="rect") || tag.startsWith("alpha"))
      throw unsupported();
    // Image recolouring, transparency and art effects are not rendered.
    if (tag==="blip" && Array.from(el.children).some(n=>n.localName!=="extLst")) throw unsupported();
  }
}

export async function convert(file,budget,signal,progress) {
  const zip=await window.JSZip.loadAsync(await file.arrayBuffer());
  const read=path=>parse(zip.file(path),budget,signal);
  const body=first(await read("word/document.xml"),"body");
  if (!body) throw new DocumentError("Word本文がありません。");
  checkContent(body);
  const styles=readStyles(zip.file("word/styles.xml")?await read("word/styles.xml"):null);
  const warnings=new Set();
  const remaining=new Set(all(body,"t").filter(n=>n.textContent.trim()));
  for (const drawing of all(body,"drawing")) {
    checkDrawing(drawing);
    remaining.add(drawing);
  }
  for (const trPr of all(body,"trPr")) {
    const flag=child(trPr,"hidden");
    if (flag && !/^(?:0|off|false)$/i.test(attr(flag,"val")))
      throw new DocumentError("非表示の表の行を取り除いたコピーを選んでください。");
  }
  const incomplete=()=>new DocumentError("本文の一部を再現できません。図形・特殊な表・数式などを整理したコピーを選んでください。");
  if (["txbxContent","altChunk","footnoteReference","endnoteReference","sym","object","oMath","oMathPara","AlternateContent"].some(tag=>first(body,tag))) throw incomplete();
  if (["headerReference","footerReference"].some(tag=>first(body,tag)) ||
      Object.keys(zip.files).some(path=>/^word\/(header|footer)\d*\.xml$/i.test(path)))
    warnings.add("ヘッダーとフッターは省略しました。");
  if (all(body,"sectPr").length>1) warnings.add("複数のセクションを最初の用紙設定に統一しました。");
  if (first(body,"pict") || first(body,"shape")) warnings.add("図形は省略しました。");
  const external=new Set();
  const media=new Map();
  const rels=zip.file("word/_rels/document.xml.rels");
  if (rels) {
    for (const rel of all(await parse(rels,budget,signal),"Relationship")) {
      if (/\/styles$/i.test(attr(rel,"Type")||"") && !/^(?:\/word\/)?styles\.xml$/.test(attr(rel,"Target")||""))
        throw new DocumentError("スタイルを確認できません。整理したコピーを選んでください。");
      if (attr(rel,"TargetMode")==="External") { external.add(attr(rel,"Id")); continue; }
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
  let y=top,dirty=false,content=false,characters=0;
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
    if (height>bottom-top) throw new DocumentError("内容が用紙の高さを超えています。");
    if (dirty && y+height>bottom) await flush();
  }
  async function picture(drawing) {
    remaining.delete(drawing);
    const blip=first(drawing,"blip"),extent=first(drawing,"extent");
    if (!blip) { warnings.add("図形は省略しました。"); return; }
    const id=attr(blip,"embed");
    if (external.has(id) || (!id && attr(blip,"link"))) {
      warnings.add("外部参照の画像は取得せず省略しました。");
      return;
    }
    const data=await unpack(media.get(id),15*1024**2,budget,signal);
    const [iw,ih]=dimensions(new Uint8Array(await data.arrayBuffer()));
    chargePixels(budget,iw,ih);
    const url=URL.createObjectURL(data);
    try {
      const img=new Image();
      img.src=url;
      await img.decode();
      signal.throwIfAborted();
      if (img.naturalWidth*img.naturalHeight!==iw*ih) throw incomplete();
      const width=Number(attr(extent,"cx"))/12700||img.width*.75;
      const height=Number(attr(extent,"cy"))/12700||img.height*.75;
      if (!(Number.isFinite(width+height)&&width>0&&height>0)) throw incomplete();
      const k=Math.min(1,(right-left)/width,(bottom-top)/height);
      await space(height*k);
      ctx.drawImage(img,left,y,width*k,height*k);
      y+=height*k;
      dirty=content=true;
    } finally { URL.revokeObjectURL(url); }
  }

  // Plan lines before drawing. This lets a table move one whole row to the
  // next page without cutting a cell, and applies the same rules inside cells.
  function paragraph(p,width) {
    const para=styles.paragraph(p), blocks=[];
    if (para.pageBreak) blocks.push({kind:"page",before:true});
    let chars=[],initial=true;
    function emit(force=false) {
      if (!chars.length && !force) return;
      let offset=0;
      do {
        const indent=Math.max(0,para.left+(initial?para.first:0));
        const available=width-indent-Math.max(0,para.right);
        if (available<=0) throw new DocumentError("段落の字下げが用紙幅を超えています。");
        const end=chars.length ? wrapEnd(chars,offset,available) : 0;
        const glyphs=chars.slice(offset,end);
        const length=glyphs.reduce((sum,g)=>sum+g.width,0);
        const height=(glyphs.length?glyphs.reduce((m,g)=>Math.max(m,g.size),0):para.size)*1.4;
        const factor=para.align==="center"?.5:["right","end"].includes(para.align)?1:0;
        blocks.push({kind:"line",glyphs,dx:indent+factor*(available-length),height});
        offset=end;
        initial=false;
      } while(offset<chars.length);
      chars=[];
    }
    for (const r of all(p,"r")) {
      const {size,bold,color}=styles.run(r,para);
      const font=(bold?"bold ":"")+size+'px "Yu Mincho","Noto Serif CJK JP",serif';
      ctx.font=font;
      for (const node of r.children) {
        const tag=node.localName;
        if (tag==="br" || tag==="cr") {
          const page=attr(node,"type")==="page";
          emit(!page);
          if (page) blocks.push({kind:"page"});
        } else if (tag==="drawing") {
          emit();
          blocks.push({kind:"picture",node});
        } else if (tag==="t" || tag==="tab" || tag==="noBreakHyphen") {
          remaining.delete(node);
          for (const text of tag==="tab"?"    ":tag==="noBreakHyphen"?"‑":node.textContent) {
            if (++characters>2000000 || chars.length>=100000)
              throw new DocumentError("本文や段落が長すぎます。文書を分けてください。");
            chars.push({text,width:ctx.measureText(text).width,font,color,size});
            if (text.trim()) content=true;
          }
        }
      }
    }
    emit(!blocks.length);
    const firstLine=blocks.find(b=>b.kind==="line");
    if (firstLine) {
      firstLine.gap=Math.max(0,para.before);
      firstLine.height+=firstLine.gap;
      blocks.at(-1).after=Math.max(0,para.after);
    }
    return blocks;
  }

  function paint(block,x,y) {
    x+=block.dx;
    for (const glyph of block.glyphs) {
      ctx.font=glyph.font;
      ctx.fillStyle=glyph.color;
      ctx.fillText(glyph.text,x,y+(block.gap||0));
      x+=glyph.width;
    }
  }

  async function table(tbl) {
    styles.table(tbl);
    if (first(tbl,"tbl") || first(tbl,"vMerge") || first(tbl,"hMerge") ||
        all(tbl,"gridSpan").some(el=>attr(el,"val")!=="1"))
      throw new DocumentError("結合セルや入れ子の表は、通常の表に直してから変換してください。");
    const grid=children(child(tbl,"tblGrid"),"gridCol").map(el=>Number(attr(el,"w")));
    for (const row of children(tbl,"tr")) {
      const cells=children(row,"tc");
      if (!cells.length) continue;
      const widths=columns(right-left,grid,cells.length);
      if (!grid.length || grid.length!==cells.length || grid.some(w=>!(w>0)))
        warnings.add("幅を取得できない表は等幅で配置しました。");
      const plans=cells.map((cell,i)=>{
        const blocks=children(cell,"p").flatMap(p=>paragraph(p,widths[i]-6));
        if (blocks.some(b=>b.kind!=="line")) throw new DocumentError("表の中の画像や改ページを取り除いてから変換してください。");
        return blocks;
      });
      const height=Math.max(...plans.map(lines=>lines.reduce((h,b)=>h+b.height+(b.after||0),0)))+8;
      if (height>bottom-top) throw new DocumentError("表の行が用紙に収まりません。");
      await space(height);
      let x=left;
      plans.forEach((lines,i)=>{
        ctx.strokeRect(x,y,widths[i],height);
        let dy=y+4;
        for (const block of lines) {
          paint(block,x+3,dy);
          dy+=block.height+(block.after||0);
        }
        x+=widths[i];
      });
      dirty=content=true;
      y+=height;
    }
    y+=6;
  }
  try {
    for (const node of body.children) {
      signal.throwIfAborted();
      if (node.localName==="p") {
        for (const block of paragraph(node,right-left)) {
          if (block.kind==="page") { if (!block.before || dirty) await flush(); }
          else if (block.kind==="picture") await picture(block.node);
          else {
            await space(block.height);
            paint(block,left,y);
            y+=block.height;
            dirty=true;
          }
          y+=block.after||0;
        }
      } else if (node.localName==="tbl") await table(node);
      else if (node.localName!=="sectPr") warnings.add("未対応の書式を省略しました。");
    }
    if (remaining.size) throw incomplete();
    if (!content) throw new DocumentError("変換できる本文や画像がありません。");
    if (dirty) await flush();
    return {bytes:await pdf.save(),previews,skipped:warnings.size>0,warnings:[...warnings]};
  } finally { canvas.width=canvas.height=0; }
}
