import {DocumentError} from "./styles.mjs";

const opening=/^[（「『［｛【〈《〔“‘(\[{]$/u;
const closing=/^[、。，．・！？：；）」』］｝】〉》〕”’.,!?;:)\]}]$/u;

// Return the end of a line without dropping the overflow text. When a whole
// cluster cannot fit, prefer an emergency break to omitting any characters.
export function wrapEnd(glyphs,start,width) {
  let end=start,used=0;
  while(end<glyphs.length && used+glyphs[end].width<=width) used+=glyphs[end++].width;
  if (start===end) throw new DocumentError("文字が用紙に収まりません。字下げや文字サイズを確認してください。");
  if (end===glyphs.length) return end;
  let legal=end;
  while(legal>start && (opening.test(glyphs[legal-1].text)||closing.test(glyphs[legal].text))) legal--;
  return legal===start ? end : legal;
}

export function columns(width,grid,count) {
  if (!count || count>100) throw new DocumentError("表の列数を確認してください。");
  const sum=grid.reduce((n,w)=>n+w,0);
  const widths=grid.length===count && grid.every(w=>Number.isFinite(w)&&w>0) && Number.isFinite(sum)
    ? grid.map(w=>width*w/sum) : Array(count).fill(width/count);
  if (widths.some(w=>w<15)) throw new DocumentError("表の列幅が狭すぎます。");
  return widths;
}

// Inspect dimensions before invoking an image decoder. No SVG/HTML or
// document-provided remote resource can be substituted for the embedded image.
export function dimensions(data) {
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
  if (data.length>=24 && view.getUint32(0)===0x89504e47 && view.getUint32(4)===0x0d0a1a0a &&
      view.getUint32(8)===13 && view.getUint32(12)===0x49484452)
    return [view.getUint32(16),view.getUint32(20)];
  if (data[0]===255 && data[1]===216) {
    let i=2;
    while (i+3<data.length && data[i]===255) {
      while(data[i]===255) i++;
      const marker=data[i++];
      if (marker===0xda || marker===0xd9 || i+2>data.length) break;
      const len=view.getUint16(i);
      if (len<2 || i+len>data.length) break;
      if (marker>=0xc0 && marker<=0xcf && ![0xc4,0xc8,0xcc].includes(marker) && len>=8)
        return [view.getUint16(i+5),view.getUint16(i+3)];
      i+=len;
    }
  }
  throw new DocumentError("本文の画像を確認できません。PNG または JPEG の画像に置き換えてください。");
}

export function chargePixels(budget,w,h) {
  if (!(w>0 && h>0 && w<=12000 && h<=12000 && w*h<=25000000))
    throw new DocumentError("画像は長辺12000px、1枚2500万画素までです。");
  budget.pixels=(budget.pixels??0)+w*h;
  if (budget.pixels>100000000) throw new DocumentError("画像が合計1億画素を超えています。文書を分けてください。");
}

export function chargeBytes(budget,amount) {
  budget.unpacked=(budget.unpacked??0)+amount;
  if (budget.unpacked>100*1024**2) throw new DocumentError("展開後の合計が100 MiBを超えました。文書を分けてください。");
}
