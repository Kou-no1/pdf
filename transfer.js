// A one-use same-origin channel. Only a random handle travels in the fragment.
window.ToolboxTransfer = (() => {
  const labels = {print:"圧縮・印刷", mark:"書き込み・黒塗り", excel:"Excelに変換", docx:"Wordに変換", pages:"ページを編集", merge:"別のPDFと連結", image:"画像に変換", photos:"選択画像をPDFに"};
  function receive(tool, load) {
    const token = location.hash.slice(1);
    if (!/^transfer-[a-f0-9-]{36}$/.test(token) || !window.BroadcastChannel) return;
    history.replaceState(null,"",location.pathname + location.search);
    const channel = new BroadcastChannel(token);
    const timer = setTimeout(() => {
      channel.close();
      document.getElementById("status").textContent="受け取れませんでした。元のタブから再度お試しください。";
    },30000);
    channel.onmessage = ({data}) => {
      clearTimeout(timer);
      channel.close();
      if (data.tool===tool && Array.isArray(data.files) && data.files.every(f=>f instanceof File)) load(data.files);
    };
    channel.postMessage(tool);
  }
  function buttons(source, getFiles) {
    const box = document.getElementById("next");
    if (!window.BroadcastChannel || !crypto.randomUUID) return;
    const hint = document.createElement("p");
    hint.textContent="続けて使う（新しいタブ）";
    box.append(hint);
    for (const target of source==="image" ? ["photos"] : ["pages","merge","image","docx","print","mark","excel"]) {
      if (source===target) continue;
      const button = document.createElement("button");
      button.type="button";
      button.dataset.target=target;
      button.className="btn secondary";
      button.textContent=labels[target];
      button.onclick=()=>{
        const files=getFiles();
        if (!files?.length) return;
        const token="transfer-"+crypto.randomUUID();
        const channel=new BroadcastChannel(token);
        const timer=setTimeout(()=>{
          channel.close();
          hint.textContent="転送できませんでした。ポップアップを許可するか、保存して開いてください。";
        },30000);
        channel.onmessage=({data})=>{
          if(data!==target) return;
          clearTimeout(timer);
          channel.postMessage({tool:target,files});
          channel.close();
        };
        window.open("../"+target+"/#"+token,"_blank","noopener,noreferrer");
      };
      box.append(button);
    }
  }
  return {receive,buttons};
})();
