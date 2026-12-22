// Exactly one safe path segment, including on Windows and decomposing filesystems.
export function makeSafeEntry(stem) {
  let name=String(stem).normalize("NFKC")
    .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu,"_")
    .replace(/^[. ]+|[. ]+$/g,"");
  if (!name || /^(?:CON|PRN|AUX|NUL|COM\d|LPT\d)(?:\.|$)/i.test(name)) name="PDF_"+name;
  const encoder=new TextEncoder();
  let out="", bytes=4;
  for (const c of name) {
    bytes+=encoder.encode(c).length;
    if (bytes>200 || out.length+c.length>96) break;
    out+=c;
  }
  return out.replace(/[. ]+$/,"")+".pdf";
}
export function checkUnique(names) {
  return new Set(names.map(n=>n.normalize("NFKC").toUpperCase())).size===names.length;
}
