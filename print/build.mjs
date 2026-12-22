import {render,encode,check} from "../tools/io.mjs";
import {counts,sheet,slot,placement} from "./core.mjs";
import {chooseTarget,jpegModes} from "./target.mjs";

// Each attempt starts from the source, including when a previous one was smaller.
async function compose({file,pdf,signal,layout,numbered,first,onProgress},mode) {
  if (mode==="original") return new Uint8Array(await file.arrayBuffer());
  const count=counts[layout], total=pdf.numPages;
  const {PDFDocument,StandardFonts,degrees}=window.PDFLib;
  const out=await PDFDocument.create();
  const source=mode==="none" ? await PDFDocument.load(await file.arrayBuffer()) : null;
  const font=numbered && await out.embedFont(StandardFonts.Helvetica);
  let target, bytes=0;
  for (let i=0;i<total;i++) {
    signal.throwIfAborted();
    onProgress?.(mode,i+1,total);
    const page=await pdf.getPage(i+1);
    try {
      const {width:w,height:h,rotation}=page.getViewport({scale:1});
      const [W,H]=sheet(layout,w,h);
      if (i%count===0) {
        target=out.addPage([W,H]);
        if (numbered) {
          const text=String(first+Math.floor(i/count)), size=Math.min(11,H*.09,W*.09);
          target.drawText(text,{x:(W-font.widthOfTextAtSize(text,size))/2,y:Math.min(8,H*.05),font,size});
        }
      }
      const box=slot(layout,i%count,W,H,w,h,numbered);
      if (source) {
        const original=source.getPage(i);
        if (original.node.Contents()) {
          const [left,bottom,right,top]=page.view;
          const embedded=await out.embedPage(original,{left,bottom,right,top});
          target.drawPage(embedded,{...placement(box,rotation),rotate:degrees(-rotation)});
        }
      } else {
        const {dpi,quality}=jpegModes[mode];
        const {canvas}=await render(page,dpi*Math.min(1,box.width/w),undefined,6000000,signal);
        try {
          const data=await encode(canvas,"image/jpeg",quality);
          signal.throwIfAborted();
          bytes+=data.length;
          if (bytes>100*1024**2) return null;
          target.drawImage(await out.embedJpg(data),box);
        } finally {
          canvas.width=canvas.height=0;
        }
      }
    } finally {
      page.cleanup();
    }
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  signal.throwIfAborted();
  const data=await out.save();
  signal.throwIfAborted();
  return data.length<=150*1024**2 ? data : null;
}

export async function makePrint({file,pdf,signal,targetBytes,rebuild=false,
  layout="one",numbered=false,first=1,onProgress,quality="target"}) {
  const build=mode=>compose({file,pdf,signal,layout,numbered,first,onProgress},mode);
  if (quality!=="target") {
    const data=await build(quality);
    check(data,"出力が大きすぎます。原稿を分割してください。");
    return {mode:quality,data,attempts:[]};
  }
  const result=await chooseTarget({targetBytes,sourceBytes:file.size,modified:layout!=="one"||numbered,
    rebuild,build,signal});
  check(result,"どの画質でも出力上限を超えました。原稿を分割してください。");
  return result;
}
