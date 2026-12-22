import test from "node:test";
import assert from "node:assert/strict";
import {parseTsv,fromTextItems,matchTerms} from "../tools/layout.mjs";

test("B03 OCR preserves TSV reading order, original page and upper-left bounds",()=>{
  const rows=["5\t1\t2\t3\t4\t1\t5\t20\t10\t15\t89.2\t氏",
    "5\t1\t2\t3\t4\t2\t5\t35\t10\t15\t-1\t名",
    "5\t1\t2\t3\t4\t3\t95\t35\t10\t15\t60\t外"];
  const spans=parseTsv(rows.join("\n"),{width:100,height:100,page:7});
  assert.deepEqual(spans.map(s=>s.order),[0,1,2]);
  assert.deepEqual(spans[0],{box:{x:.05,y:.2,w:.15-.05,h:.35-.2},page:7,line:"1.2.3.4",
    text:"氏",source:"ocr",order:0,confidence:89.2});
  assert.equal(spans[1].confidence,null);
  assert.equal(spans[2].box,null);
});
test("B03 shifted origin and 90 degree viewport map all four corners",()=>{
  const content={items:[{str:"AB",transform:[10,0,0,10,50,60],width:20,fontName:"F"}],
    styles:{F:{ascent:.8,descent:-.2}}};
  const normal=fromTextItems(content,{transform:[1,0,0,-1,-20,120],width:100,height:100},3);
  const rotated=fromTextItems(content,{transform:[0,1,1,0,-20,-20],width:100,height:100},3);
  assert.equal(normal[0].box.x,.3);
  assert.equal(normal[0].box.y,.52);
  assert.equal(rotated[0].box.x,.38);
  assert.equal(rotated[0].box.y,.3);
  content.styles.F.vertical=true;
  assert.equal(fromTextItems(content,{},3)[0].box,null);
});
test("B05 name normalization maps to the entire original spans but not across whitespace-separated columns",()=>{
  const s=(text,x,line="1")=>({text,box:{x,y:.25,w:.1,h:.04},page:3,line,source:"text"});
  const same=[s("見 本",.1),s("あお",.2)];
  const [candidate]=matchTerms(same,["見本 あお"]);
  assert.equal(candidate.text,"見 本あお");
  assert.equal(candidate.box.x,.1);
  assert.ok(Math.abs(candidate.box.w-.2)<1e-8);
  assert.equal(matchTerms([...same,s("う",.7)],["あおう"]).length,0);
  assert.equal(matchTerms([same[0],s("あお",.2,"2")],["見本あお"]).length,0);
  const detected=matchTerms([s("０１２−３４５６‐７８９０",.1),
    s("test@example.invalid",.7)],["012-3456-7890"]);
  assert.equal(detected.length,2);
  assert.match(detected[0].reason,/電話/);
  assert.match(detected[0].reason,/名簿/);
  assert.match(detected[1].reason,/メール/);
});
