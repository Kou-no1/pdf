// Decisions are hints for the operator. No automatic reassignment or confirmation.
function normalize(text) { return text.normalize("NFKC").replace(/\s+/g,""); }
export function samePaper(a,b) {
  return Math.abs(a.width-b.width)<=0.5 && Math.abs(a.height-b.height)<=0.5 && a.rotation===b.rotation;
}
export function insideField(spans,area) {
  return spans.filter(({box})=>box && box.x>=area.x && box.y>=area.y &&
    box.x+box.w<=area.x+area.w && box.y+box.h<=area.y+area.h);
}
export function readings(spans) {
  const words=spans.filter(s=>s.text.trim());
  return { value:words.map(s=>s.text).join(" ").trim(),
    weak:words.some(s=>s.source==="ocr" && !(s.confidence>=80)) };
}
export function compare(person,fields,people) {
  const sameName=person.name && people.some(p=>p.id!==person.id && normalize(p.name)===normalize(person.name));
  let uncertain=!!sameName;
  for (const key of Object.keys(fields)) {
    const {ocr,text}=fields[key];
    const expected=normalize(person[key]);
    const imageValue=normalize(ocr.value), layerValue=normalize(text.value);
    if (ocr.weak || !imageValue || !expected) uncertain=true;
    for (const source of [ocr,text]) {
      if (!source.value) continue;
      if (key==="id" && (source.value.normalize("NFKC").match(/\d+/g)?.length??0)>1) return "不一致";
      const value=normalize(source.value);
      if (value!==expected) {
        if (key==="id" && /^\d+$/.test(value) && Number(value)===Number(expected)) uncertain=true;
        else return "不一致";
      }
    }
  }
  return uncertain?"要確認":"一致候補";
}
export function agrees(person,id,name,withName) {
  return /^[0-9]{1,8}$/.test(id.trim()) && id.trim()===person.id &&
    (!withName || (!!person.name && normalize(name)===normalize(person.name)));
}
export function nextBatch(results) {
  const indices=[];
  for (const [i,r] of results.entries()) if (!r && indices.length<10) indices.push(i);
  return indices;
}
