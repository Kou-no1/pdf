const prepare = document.getElementById("prepare");
const state = document.getElementById("offlineState");
const install = document.getElementById("install");
let promptInstall;

window.addEventListener("beforeinstallprompt",e=>{
  e.preventDefault();
  promptInstall=e;
  install.hidden=false;
});
install.onclick=async ()=>{
  install.hidden=true;
  await promptInstall.prompt();
  promptInstall=null;
};

function ready() {
  state.textContent="オフライン用の保存が完了しました。端末のストレージ整理で消える場合があります。";
  prepare.textContent="更新を確認";
  prepare.disabled=false;
}
function observe(worker) {
  function update() {
    if (worker.state==="activated") ready();
    if (worker.state==="installed" && navigator.serviceWorker.controller) {
      state.textContent="更新を保存しました。道具箱のタブをすべて閉じて開き直すと反映されます。";
      prepare.disabled=false;
    }
    if (worker.state==="redundant") failed();
  }
  worker.addEventListener("statechange",update);
  update();
}
function failed() {
  state.textContent="保存に失敗しました。通信環境と端末の空き容量を確認してもう一度お試しください。";
  prepare.disabled=false;
}
if ("serviceWorker" in navigator && window.isSecureContext) {
  const script = new URL("./sw.js",location.href).href;
  navigator.serviceWorker.addEventListener("message",e=>{
    if (e.source?.scriptURL===script && e.data?.type==="pdf-progress") {
      state.textContent="保存中 "+e.data.done+" / "+e.data.total;
    }
  });
  navigator.serviceWorker.getRegistration("./").then(reg=>{
    if (reg?.active?.scriptURL===script) {
      ready();
      if (reg.installing || reg.waiting) observe(reg.installing || reg.waiting);
    }
  }).catch(()=>{});
  prepare.disabled=false;
  prepare.onclick=async ()=>{
    prepare.disabled=true;
    state.textContent="オフライン用のファイルを準備しています…";
    try {
      const reg=await navigator.serviceWorker.register("./sw.js",{scope:"./",updateViaCache:"none"});
      if (reg.installing || reg.waiting) observe(reg.installing || reg.waiting);
      else if (reg.active) ready();
      else failed();
    } catch { failed(); }
  };
} else {
  state.textContent="この環境ではオフライン保存を利用できません。";
}
