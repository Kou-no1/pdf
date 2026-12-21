// Load the external converter only after an explicit choice. No files cross
// between the parent and the external site.
const openButton = document.getElementById("showConverter");
const panel = document.getElementById("converter");
const host = document.getElementById("frameHost");
openButton.hidden = false;
openButton.onclick = () => {
  if (!host.firstChild) {
    const frame = document.createElement("iframe");
    frame.title = "WordからPDFへの変換（外部サービス）";
    frame.referrerPolicy = "no-referrer";
    frame.sandbox = "allow-scripts allow-same-origin allow-downloads allow-forms allow-popups";
    frame.src = document.getElementById("external").href;
    host.append(frame);
  }
  panel.hidden = false;
  panel.focus();
  panel.scrollIntoView({block:"start"});
};
document.getElementById("closeConverter").onclick = () => {
  host.replaceChildren();
  panel.hidden = true;
  openButton.focus();
};
