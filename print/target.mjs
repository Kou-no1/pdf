// Use a decimal MB throughout the target workflow. Comparisons use bytes.
export function decimalMB(bytes) {
  const hundredths=Math.ceil(bytes/10000);
  return Math.floor(hundredths/100)+"."+String(hundredths%100).padStart(2,"0")+" MB";
}

export function parseTargetMB(value) {
  if (!/^(?:\d+|\d*\.\d0*)$/.test(String(value))) return null;
  const tenths=Number(value)*10;
  return Number.isInteger(tenths) && tenths>=1 && tenths<=500 ? tenths*100000 : null;
}

export const jpegModes = {
  normal:{dpi:150, quality:.80},
  medium:{dpi:120, quality:.70},
  small:{dpi:96, quality:.55}
};
export const modeTitle = {
  original:"元のPDF",none:"圧縮なし",normal:"150 dpi",medium:"120 dpi",small:"96 dpi"
};

// build returns null only when an output budget was exceeded. Never swallow
// parse errors or cancellation. Keep just the smallest candidate in memory.
export async function chooseTarget({targetBytes, sourceBytes, modified, rebuild, build, signal}) {
  if (!Number.isInteger(targetBytes) || targetBytes<1) throw new RangeError();
  const modes=modified ? ["none"] : [];
  if (!modified && !rebuild && sourceBytes<=targetBytes) modes.push("original");
  modes.push("normal","medium","small");
  const attempts=[];
  let best=null;
  for (const mode of modes) {
    signal.throwIfAborted();
    const data=await build(mode);
    signal.throwIfAborted();
    attempts.push({mode,bytes:data?.byteLength??null});
    if (!data) continue;
    if (data.byteLength===0) throw new Error("Empty PDF");
    if (!best || data.byteLength<best.data.byteLength) best={mode,data};
    if (data.byteLength<=targetBytes) return {...best,met:true,attempts};
  }
  return best && {...best,met:false,attempts};
}
