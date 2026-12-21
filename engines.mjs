const CDN="https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/";
let enginePromise,zipPromise;
function engine(){
  if(!enginePromise)enginePromise=import(CDN+"legacy/build/pdf.min.mjs").then(lib=>{
    lib.GlobalWorkerOptions.workerSrc=CDN+"legacy/build/pdf.worker.min.mjs";return lib;
  }).catch(e=>{enginePromise=null;throw e});
  return enginePromise;
}
function zipEngine(){
  if(window.JSZip)return Promise.resolve(window.JSZip);
  if(!zipPromise)zipPromise=new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.crossOrigin="anonymous";
    script.integrity="sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG";
    script.src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
    script.onload=()=>window.JSZip?resolve(window.JSZip):reject(Error("ZIP library unavailable"));
    script.onerror=()=>{script.remove();reject(Error("ZIP library unavailable"))};
    document.head.append(script);
  }).catch(e=>{zipPromise=null;throw e});
  return zipPromise;
}
export {CDN, engine, zipEngine};
