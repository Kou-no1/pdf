// Only fixed, integrity-checked resources leave the browser as GET requests.
const resources = [
  ["tesseract.js-core@6.0.0/tesseract-core-lstm.wasm.js",
    "sha384-lWCMZAMtmOXuoKarpaWpLArXiQPvYZg+0fqxA+vFgnwbHhJaHuJpK/DrhhbEPgVA"],
  ["@tesseract.js-data/jpn@1.0.0/4.0.0_best_int/jpn.traineddata.gz",
    "sha384-OlgrInD77KoJd+WsE8cHWtmI3mKzvi69lIv6JSH3t3bFDa4/vH8MaxvO1mdX3UQ3"]
];

const verticalModel = [
  "@tesseract.js-data/jpn_vert@1.0.0/4.0.0_best_int/jpn_vert.traineddata.gz",
  "sha384-MSOy9NMSEWh59UqlQMUxPRgz3NKZvV2xkNk/0KGL/4whxYbeldVWl+dpRXxkgw+2"
];

export async function startOCR(signal,vertical=false) {
  const files = vertical ? [resources[0],verticalModel] : resources;
  const [script, language] = await Promise.all(files.map(async ([path, integrity]) => {
    const response = await fetch("https://cdn.jsdelivr.net/npm/" + path, {
      integrity, credentials:"omit", referrerPolicy:"no-referrer", signal
    });
    if (!response.ok) throw Error();
    return response.arrayBuffer();
  }));
  signal.throwIfAborted();
  const worker = new Worker(new URL("./ocr-worker.js", import.meta.url));
  let disposed=false, pending=false;
  function dispose() {
    if (disposed) return;
    disposed=true;
    signal.removeEventListener("abort",dispose);
    worker.terminate();
  }
  signal.addEventListener("abort", dispose, {once:true});
  function request(data, transfer = []) {
    signal.throwIfAborted();
    if (disposed || pending) throw Error("OCR is not ready");
    pending=true;
    return new Promise((resolve,reject) => {
      const fail = () => finish({failed:true});
      const timer = setTimeout(fail, 90000);
      function finish(reply) {
        if (!pending) return;
        pending=false;
        clearTimeout(timer);
        signal.removeEventListener("abort",fail);
        worker.onerror = worker.onmessage = worker.onmessageerror = null;
        if (reply.failed) { dispose(); reject(Error()); }
        else resolve(reply);
      }
      signal.addEventListener("abort", fail, {once:true});
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = event => finish(event.data);
      try { worker.postMessage(data,transfer); } catch { fail(); }
    });
  }
  await request({script,language,vertical},[script,language]);
  const recognize=async (jpeg,mode="page") => {
    const reply=await request({jpeg,mode});
    return mode==="words" || mode==="layout" ? reply.tsv : normalizeJapanese(reply.text);
  };
  return Object.assign(recognize,{dispose});
}

// Tesseract can insert a space between each Japanese glyph. Retain Latin
// word boundaries, deliberate wide spaces and line breaks.
export function normalizeJapanese(text) {
  return text.replace(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー、。]) (?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー、。])/gu, "$1").trim();
}
