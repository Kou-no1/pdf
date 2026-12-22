import {engine} from "../engines.mjs";

// PDF.js can transfer/detach its input. Keep the original bytes for the final download.
export async function openProof(bytes) {
  const lib=await engine();
  const task=lib.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,disableWorkerRendering:true});
  try { const pdf=await task.promise; pdf.destroy=()=>task.destroy(); return pdf; }
  catch (error) { await task.destroy().catch(()=>{}); throw error; }
}
