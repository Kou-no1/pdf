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
  const labels = {worksheet:"プリント再利用", scan:"スキャン補正", individual:"個人別に分ける", print:"圧縮・印刷", mark:"書き込み・黒塗り", excel:"Excelに変換", docx:"Wordに変換", pages:"ページを編集", merge:"別のPDFと連結", image:"画像に変換", photos:"選択画像をPDFに"};
  const pdfTargets=["pages","merge","image","docx","print","mark","excel","scan","individual","worksheet"];
  const nextStep={
    photos:"写真 → 補正 → PDF。追加前に切り抜きと向きを確認します。PDFをさらに補正するとJPEGを再圧縮する場合があります。",
    scan:"補正PDF → OCR → Word。「Wordに変換」で画像OCRを選び、読み取った文字を校正します。画像化したPDFは文字検索できません。",
    mark:"黒塗り確認 → 圧縮。確認した画像PDFを圧縮できます。文字検索はできません。再圧縮後は細い文字を確認してください。",
    print:"JPEGにすると文字検索ができません。繰り返し圧縮すると画質が落ちるので、元の原稿からやり直してください。",
    word:"このPDFは画像です。文字の検索はできません。印刷する前に各ページの体裁を確認してください。",
    worksheet:"画像PDFになりました。余白や答えの消し残しを確認してから印刷してください。",
    image:"画像を選び、写真と同じ手順でPDFにできます。画像化すると文字検索はできません。"
  };
  function receive(tool, load) {
    const token = location.hash.slice(1);
    if (!/^transfer-[a-f0-9-]{36}$/.test(token) || !window.BroadcastChannel) return;
    history.replaceState(null,"",location.pathname + location.search);
    const deadline=Date.now()+30000;
    const channel = new BroadcastChannel(token);
    // A manual choice takes precedence over an earlier transfer, including
    // messages already queued when the user picked or dropped a new file.
    function manual(event) {
      if (event.target?.type==="file" && event.target.files?.length || event.dataTransfer?.files?.length) close();
    }
    function close() {
      if (!pending.delete(close)) return false;
      clearTimeout(timer);
      removeEventListener("change",manual,true);
      removeEventListener("drop",manual,true);
      channel.close();
      return true;
    }
    pending.add(close);
    addEventListener("change",manual,true);
    addEventListener("drop",manual,true);
    const timer = setTimeout(() => {
      if (!close()) return;
      document.getElementById("status").textContent="受け取れませんでした。元のタブから再度お試しください。";
    },30000);
    channel.onmessage = ({data}) => {
      if (!close()) return;
      if (Date.now()>=deadline || data?.tool!==tool || !Array.isArray(data.files) || !data.files.length) return;
      if (tool!=="photos" && data.files.length!==1) return;
      if (data.files.every(f=>f instanceof File && f.size>0 &&
          (tool==="photos"?["image/png","image/jpeg"].includes(f.type):f.type==="application/pdf"))) load(data.files);
    };
    channel.postMessage(tool);
  }
  function buttons(source, getFiles) {
    const box = document.getElementById("next");
    if (!box || ["individual","batch","compare"].includes(source)) return;
    const hint = document.createElement("p");
    const supported=!!window.BroadcastChannel && !!window.crypto?.randomUUID;
    hint.textContent=(nextStep[source]||"仕上がりを確認して次の道具を選びます。")+
      (supported?" 新しいタブで読み込みが終わるまで、ここを開いておいてください。":"")+
      " 渡せないときは保存して開き直してください。";
    box.append(hint);
    if (!supported) return;
    const first={mark:"print",scan:"docx",photos:"scan"}[source];
    const targets=source==="image"?["photos"]:first?[first,...pdfTargets.filter(t=>t!==first)]:pdfTargets;
    for (const target of targets) {
      if (source===target) continue;
      const button = document.createElement("button");
      button.type="button";
      button.dataset.target=target;
      button.className=target===first?"btn primary":"btn secondary";
      button.textContent=labels[target];
      button.onclick=()=>{
        invalidate();
        const files=getFiles();
        if (!files?.length || box.hidden) return;
        if (source!=="image" && (files.length!==1 || files[0].type!=="application/pdf")) return;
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
