// The parent verifies both resources before sending them. No network or
// persistent filesystem is needed here. One worker processes one document.
let core, api;
async function initialize(script, language) {
  const url = URL.createObjectURL(new Blob([script], {type:"text/javascript"}));
  try { importScripts(url); }
  finally { URL.revokeObjectURL(url); }
  core = await TesseractCore({TesseractProgress() {}, print() {}, printErr() {}});
  const data = new Blob([language]).stream().pipeThrough(new DecompressionStream("gzip"));
  core.FS.writeFile("/jpn.traineddata", new Uint8Array(await new Response(data).arrayBuffer()));
  api = new core.TessBaseAPI();
  if (api.Init(null, "jpn", 1, null) !== 0) throw Error();
  api.SetPageSegMode(3); // Automatic segmentation, no orientation detection.
}

self.onmessage = async ({data}) => {
  try {
    if (data.script) {
      await initialize(data.script, data.language);
      self.postMessage({ready:true});
      return;
    }
    core.FS.writeFile("/input", data.jpeg);
    if (api.SetImageFile(1, 0) !== 0) throw Error();
    core.FS.unlink("/input");
    if (api.Recognize(null) !== 0) throw Error();
    const text = api.GetUTF8Text();
    api.Clear();
    self.postMessage({text});
  } catch {
    self.postMessage({failed:true});
  }
};
