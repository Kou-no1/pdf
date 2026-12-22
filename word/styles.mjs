// Read direct property children only. Descendant searches can accidentally use
// a style override from a later run, nested table or previous revision.
export class DocumentError extends Error {}
export const all=(node,name)=>Array.from(node.getElementsByTagNameNS("*",name));
export const first=(node,name)=>node?.getElementsByTagNameNS("*",name)[0];
export const attr=(node,key)=>Array.from(node?.attributes||[]).find(a=>a.localName===key)?.value;
export const children=(node,name)=>Array.from(node?.children||[]).filter(child=>child.localName===name);
export const child=(node,name)=>children(node,name)[0];
const value=(node,name)=>attr(child(node,name),"val");
const on=text=>!["0","false","off"].includes(String(text).toLowerCase());
const hidden=()=>new DocumentError("非表示文字や変更履歴を取り除いたコピーを選んでください。");

export function checkContent(node) {
  for(const item of all(node,"*")) {
    if (/^(?:del|ins|delText|delInstrText|moveFrom|moveTo|moveFromRangeStart|moveToRangeStart|cellIns|cellDel|cellMerge|numberingChange|tblGridChange|.*PrChange)$/.test(item.localName)) throw hidden();
    if (["vanish","webHidden","specVanish"].includes(item.localName) && on(attr(item,"val"))) throw hidden();
  }
}

function properties(p,r) {
  const out={};
  const spacing=child(p,"spacing"), indent=child(p,"ind");
  const twips=(key,v)=>{
    if (v===undefined) return;
    if (!/^-?\d+$/.test(v) || Math.abs(Number(v))>36000) throw new DocumentError("段落の余白や字下げを確認してください。");
    out[key]=Number(v)/20;
  };
  twips("before",attr(spacing,"before"));
  twips("after",attr(spacing,"after"));
  twips("left",attr(indent,"start")??attr(indent,"left"));
  twips("right",attr(indent,"end")??attr(indent,"right"));
  twips("first",attr(indent,"firstLine"));
  if (attr(indent,"hanging")!==undefined) {
    twips("first",attr(indent,"hanging"));
    out.first=-out.first;
  }
  if (child(p,"pageBreakBefore")) out.pageBreak=on(value(p,"pageBreakBefore"));
  if (child(p,"jc")) out.align=value(p,"jc");
  if (child(r,"b")) out.bold=on(value(r,"b"));
  if (child(r,"sz")) out.size=Math.min(96,Math.max(5,Number(value(r,"sz"))/2||11));
  if (child(r,"color")) {
    const rgb=value(r,"color");
    out.color=/^[0-9a-f]{6}$/i.test(rgb)?"#"+rgb:"#111";
  }
  if (["vanish","webHidden","specVanish"].some(name=>child(r,name)&&on(value(r,name)))) out.hidden=true;
  return out;
}

export function resolveStyle(definitions,id) {
  const seen=new Set(), chain=[];
  while (id) {
    if (seen.has(id) || seen.size>=16)
      throw new DocumentError("スタイルの参照が循環しているか、16段を超えています。整理したコピーを選んでください。");
    const definition=definitions.get(id);
    if (!definition) throw new DocumentError("参照したスタイルがありません。書式を整理したコピーを選んでください。");
    if (definition.props.hidden) throw hidden();
    chain.unshift(definition.props);
    seen.add(id);
    id=definition.parent;
  }
  return Object.assign({},...chain);
}

export function readStyles(xml) {
  const definitions=new Map(), cache=new Map(), standard={};
  const defaults=child(xml?.documentElement,"docDefaults");
  const base=properties(child(child(defaults,"pPrDefault"),"pPr"),child(child(defaults,"rPrDefault"),"rPr"));
  if (base.hidden) throw hidden();
  for (const style of children(xml?.documentElement,"style")) {
    const id=attr(style,"styleId"), type=attr(style,"type");
    if (!id || definitions.has(id)) throw new DocumentError("スタイルの識別子が不正です。");
    definitions.set(id,{parent:value(style,"basedOn"),props:properties(child(style,"pPr"),child(style,"rPr")),style});
    if (attr(style,"default") && on(attr(style,"default"))) standard[type]=id;
  }
  function get(id) {
    if (!id) return {};
    if (!cache.has(id)) {
      const resolved=resolveStyle(definitions,id);
      for (let key=id;key;key=definitions.get(key).parent) checkContent(definitions.get(key).style);
      cache.set(id,resolved);
    }
    return cache.get(id);
  }
  const common={size:11,color:"#111",align:"left",left:0,right:0,first:0,before:0,after:3,
    ...base,...get(standard.character)};
  return {
    paragraph(node) {
      const p=child(node,"pPr");
      return {...common,...get(value(p,"pStyle")||standard.paragraph),...properties(p)};
    },
    run(node,para) {
      const r=child(node,"rPr");
      return {...para,...get(value(r,"rStyle")),...properties(null,r)};
    },
    table(node) { get(value(child(node,"tblPr"),"tblStyle")||standard.table); }
  };
}
