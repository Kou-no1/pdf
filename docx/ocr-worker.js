// The parent verifies both resources before sending them. No network or
// persistent filesystem is needed here. One worker processes one document.
let core, api, vertical;
async function initialize(script, language) {
  const url = URL.createObjectURL(new Blob([script], {type:"text/javascript"}));
  try { importScripts(url); }
  finally { URL.revokeObjectURL(url); }
  core = await TesseractCore({TesseractProgress() {}, print() {}, printErr() {}});
  const data = new Blob([language]).stream().pipeThrough(new DecompressionStream("gzip"));
  const lang=vertical ? "jpn_vert" : "jpn";
  core.FS.writeFile("/"+lang+".traineddata", new Uint8Array(await new Response(data).arrayBuffer()));
  api = new core.TessBaseAPI();
  if (api.Init(null, lang, 1, null) !== 0) throw Error();

}

self.onmessage = async ({data}) => {
  try {
    if (data.script) {
      vertical=data.vertical;
      await initialize(data.script, data.language);
      self.postMessage({ready:true});
      return;
    }
    // Single vertical block, single cell line, sparse table words or auto page.
    api.SetPageSegMode(vertical ? 5 : data.mode==="cell" ? 7 : data.mode==="words" ? 11 : 3);
    core.FS.writeFile("/input", data.jpeg);
    if (api.SetImageFile(1, 0) !== 0) throw Error();
    core.FS.unlink("/input");
    if (api.Recognize(null) !== 0) throw Error();
    const result = (data.mode==="words" || data.mode==="layout") ? {tsv:api.GetTSVText(0)} : {text:api.GetUTF8Text()};
    api.Clear();
    self.postMessage(result);
  } catch {
    self.postMessage({failed:true});
  }
};
