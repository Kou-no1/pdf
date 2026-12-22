import {check,render,encode} from "./io.mjs";

export function checkFormat({purpose,dpi,format,paint}) {
  if (purpose==="mark") {
    check(format==="png" && dpi===180 && typeof paint==="function",
      "黒塗り・書き込みは180 dpiのPNGだけで保存できます。");
  } else {
    check(purpose==="individual" && !paint && [120,150].includes(dpi) && format==="jpeg",
      "個票の画像形式を確認してください。");
  }
}

// Render only the requested visible pages. No /Pages, resources, filename,
// annotations, OCR text or document properties are copied from the input.
export async function flatten(options) {
  checkFormat(options);
  const {pdf,pageNos,dpi,format,paint,signal,onProgress}=options;
  check(pageNos.length && pageNos.every(n=>Number.isInteger(n)&&n>=1&&n<=pdf.numPages),
    "対象ページを確認してください。");
  const out=await window.PDFLib.PDFDocument.create();
  let total=0;
  for(const [index,pageNo] of pageNos.entries()) {
    signal?.throwIfAborted();
    onProgress?.(index+1,pageNos.length);
    const page=await pdf.getPage(pageNo);
    const canvas=document.createElement("canvas");
    try {
      const view=await render(page,dpi,canvas,6000000,signal);
      await paint?.({...view,pageNo});
      signal?.throwIfAborted();
      const pixels=await encode(canvas,"image/"+format,.90);
      total+=pixels.length;
      check(total<=100*1024**2,"画像の合計が100 MiBを超えました。原稿を分けてください。");
      signal?.throwIfAborted();
      const image=format==="png" ? await out.embedPng(pixels) : await out.embedJpg(pixels);
      const {width,height}=view.base;
      out.addPage([width,height]).drawImage(image,{x:0,y:0,width,height});
      await image.embed();
    } finally {
      page.cleanup();
      canvas.width=canvas.height=0;
    }
  }
  signal?.throwIfAborted();
  const data=await out.save();
  signal?.throwIfAborted();
  return data;
}
