import {normalizeJapanese} from "./ocr.mjs";

// Keep the immutable OCR words separate from the editable lines. TSV coordinates
// refer to the exact deskewed JPEG shown here, never to another document.
export function groupLines(spans) {
  const groups=new Map();
  for (const word of spans) {
    if (!groups.has(word.line)) groups.set(word.line,[]);
    groups.get(word.line).push(word);
  }
  return Array.from(groups.values(),words=>({
    text:normalizeJapanese(words.map(word=>word.text).join(" ")),
    uncertain:words.some(({confidence,box})=>!box || confidence==null || confidence<80),
    boxes:words.every(word=>word.box) ? words.map(word=>word.box) : []
  }));
}

function element(tag,text="") {
  const node=document.createElement(tag);
  node.textContent=text;
  return node;
}

export function correctionPanel(number,image,spans) {
  const lines=groupLines(spans);
  if (lines.length>1000 || spans.length>50000) throw Error("Too many OCR lines");
  const article=element("article");
  const heading=element("h3",number+"ページ目 ・ 画像を検査（OCR）"+(image.angle?" ・ 補正 "+image.angle+"°":""));
  const columns=element("div"), source=element("div"), area=element("div");
  const img=element("img");
  img.alt=number+"ページ目の読み取り原稿";
  img.loading="lazy";
  img.width=image.width;
  img.height=image.height;
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 1 1");
  svg.setAttribute("preserveAspectRatio","none");
  svg.setAttribute("aria-hidden","true");
  columns.className="review-grid";
  source.className="review-source";
  area.className="review-lines";
  source.append(img,svg);
  columns.append(source,area);
  const field=element("textarea");
  field.id="page-"+number;
  field.rows=5;
  field.value=lines.map(row=>row.text).join("\n");
  const label=element("label",number+"ページ目の全文を修正"+(field.value?"":"（文字を検出できませんでした）"));
  label.htmlFor=field.id;
  const settings=input=>{
    input.spellcheck=false;
    input.autocomplete="off";
    input.setAttribute("autocorrect","off");
    input.setAttribute("autocapitalize","off");
  };
  settings(field);
  const inputs=[];
  function show(index) {
    svg.replaceChildren();
    if (inputs[index].value!==lines[index].text) return;
    for (const box of lines[index].boxes) {
      const rect=document.createElementNS(svg.namespaceURI,"rect");
      rect.setAttribute("x",box.x);
      rect.setAttribute("y",box.y);
      rect.setAttribute("width",box.w);
      rect.setAttribute("height",box.h);
      svg.append(rect);
    }
  }
  const rowList=element("div"),note=element("p");
  for (const [i,row] of lines.entries()) {
    const input=element("input");
    input.type="text";
    input.value=row.text;
    input.id="ocr-"+number+"-"+(i+1);
    settings(input);
    const heading=element("label",(i+1)+"行目"+(row.uncertain?" ・ 要確認":"")+(row.boxes.length?"":" ・ 位置不明"));
    heading.htmlFor=input.id;
    input.onfocus=()=>show(i);
    input.oninput=()=>{
      show(i);
      field.value=inputs.map(item=>item.value).join("\n");
    };
    rowList.append(heading,input);
    inputs.push(input);
  }
  if (lines.length) show(0);
  field.onfocus=()=>svg.replaceChildren();
  field.oninput=()=>{
    svg.replaceChildren();
    const text=field.value.split("\n");
    rowList.hidden=lines.length!==text.length;
    note.textContent=rowList.hidden ? "行数が変わったため、下の全文欄で修正してください。" : "";
    if (!rowList.hidden) inputs.forEach((item,i)=>{item.value=text[i];});
  };
  area.append(note,rowList);
  article.append(heading,columns,label,field);
  img.src=URL.createObjectURL(new Blob([image.jpeg],{type:"image/jpeg"}));
  return {number,image,field,url:img.src,article};
}
