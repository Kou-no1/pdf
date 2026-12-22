import {engine,CDN} from "../engines.mjs";

// The second click of a double-click must not confirm the page that has just
// replaced the reviewed one. Enable the button only after it was visible a while.
export const CONFIRM_DELAY=500;
export function delayedConfirm(button,delay=CONFIRM_DELAY) {
  let timer;
  function lock() {
    clearTimeout(timer);
    button.disabled=true;
  }
  return {lock,arm(allowed) {
    lock();
    timer=setTimeout(()=>{ button.disabled=!allowed(); },delay);
  }};
}

// PDF.js can transfer/detach its input. Keep the original bytes for the final download.
export async function openProof(bytes) {
  const lib=await engine();
  const task=lib.getDocument({data:new Uint8Array(bytes),cMapUrl:CDN+"cmaps/",cMapPacked:true,
    standardFontDataUrl:CDN+"standard_fonts/",wasmUrl:CDN+"wasm/",iccUrl:CDN+"iccs/",isEvalSupported:false,disableWorkerRendering:true,
    isOffscreenCanvasSupported:false,isImageDecoderSupported:false});
  try { const pdf=await task.promise; pdf.destroy=()=>task.destroy(); return pdf; }
  catch (error) { await task.destroy().catch(()=>{}); throw error; }
}
