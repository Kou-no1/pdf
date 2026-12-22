// A one-use same-origin channel. Only a random handle travels in the fragment.
window.ToolboxTransfer = (() => {
  const pending=new Set();
  function invalidate(){
    for (const close of pending) close();
    pending.clear();
  }
  window.addEventListener("pagehide",()=>{
    invalidate();
    for (const el of document.querySelectorAll("input,textarea")) {
      if (el.type==="file" || el.type==="password" || el.type==="text" || el.tagName==="TEXTAREA") el.value="";
    }
    if (document.body) document.body.hidden=true;
  });
  window.addEventListener("pageshow",e=>{if(e.persisted) location.reload();});
  const labels = {scan:"スキャン補正", individual:"個人別に分ける", print:"圧縮・印刷", mark:"書き込み・黒塗り", excel:"Excelに変換", docx:"Wordに変換", pages:"ページを編集", merge:"別のPDFと連結", image:"画像に変換", photos:"選択画像をPDFに"};
  function receive(tool, load) {
    const token = location.hash.slice(1);
    if (!/^transfer-[a-f0-9-]{36}$/.test(token) || !window.BroadcastChannel) return;
    history.replaceState(null,"",location.pathname + location.search);
    const deadline=Date.now()+30000;
    const channel = new BroadcastChannel(token);
    addEventListener("pagehide",()=>{clearTimeout(timer);channel.close()},{once:true});
    const timer = setTimeout(() => {
      channel.close();
      document.getElementById("status").textContent="受け取れませんでした。元のタブから再度お試しください。";
    },30000);
    channel.onmessage = ({data}) => {
      clearTimeout(timer);
      channel.close();
      if (Date.now()>=deadline || data?.tool!==tool || !Array.isArray(data.files) || !data.files.length) return;
      if (tool!=="photos" && data.files.length!==1) return;
      if (data.files.every(f=>f instanceof File && f.size>0 &&
          (tool==="photos"?["image/png","image/jpeg"].includes(f.type):f.type==="application/pdf"))) load(data.files);
    };
    channel.postMessage(tool);
  }
  function buttons(source, getFiles) {
    const box = document.getElementById("next");
    if (source==="individual" || !window.BroadcastChannel || !crypto.randomUUID) return;
    const hint = document.createElement("p");
    hint.textContent="続けて使う（新しいタブ）";
    box.append(hint);
    for (const target of source==="image" ? ["photos"] : ["pages","merge","image","docx","print","mark","excel","scan","individual"]) {
      if (source===target) continue;
      const button = document.createElement("button");
      button.type="button";
      button.dataset.target=target;
      button.className="btn secondary";
      button.textContent=labels[target];
      button.onclick=()=>{
        invalidate();
        const files=getFiles();
        if (!files?.length) return;
        const token="transfer-"+crypto.randomUUID();
        const deadline=Date.now()+30000;
        const channel=new BroadcastChannel(token);
        const close=()=>{
          pending.delete(close);
          clearTimeout(timer);
          channel.close();
        };
        pending.add(close);
        const timer=setTimeout(()=>{
          close();
          hint.textContent="転送できませんでした。ポップアップを許可するか、保存して開いてください。";
        },30000);
        channel.onmessage=({data})=>{
          if(Date.now()>=deadline) return close();
          if(data!==target || !pending.has(close)) return;
          channel.postMessage({tool:target,files});
          close();
        };
        window.open("../"+target+"/#"+token,"_blank","noopener,noreferrer");
      };
      box.append(button);
    }
  }
  return {receive,buttons,invalidate};
})();
