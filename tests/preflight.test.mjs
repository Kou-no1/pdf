import test from "node:test";
import assert from "node:assert/strict";
import {combine,decision,termsFor} from "../mark/check.mjs";
import {parseRoster} from "../individual/roster.mjs";
import {matchTerms} from "../tools/layout.mjs";

test("P24 name terms reuse the roster parser; ignore missing names and reject more than 100 lines",()=>{
  const {rows}=parseRoster("出席番号\t氏名\n01\t見本 あお\n02\t\n03\t見本 あお");
  assert.deepEqual(termsFor("例\n例",rows),["例","見本 あお"]);
  assert.throws(()=>termsFor("例\n".repeat(101),rows));
});
test("B05 normalize name and dash variants; distinct pages and uncertain locations stay separate",()=>{
  const box={x:.1,y:.2,w:.4,h:.1};
  const hit=(text,page=1,region=box)=>matchTerms([{text,page,line:"1",box:region}],["見本 あお"]);
  const phone=hit("０９０－１２３４－５６７８");
  const email=hit("fixture@example.test");
  const name=hit("見本あお");
  const groups=combine([...phone,...email,...name,...hit("見本あお",2),...hit("見本あお",1,null)]);
  assert.equal(groups.length,3);
  assert.match(groups[0].reason,/電話番号/);
  assert.match(groups[0].reason,/メール/);
  assert.match(groups[0].reason,/名簿/);
  assert.equal(groups[1].page,2);
  assert.equal(groups[2].box,null);
});
test("B06 removed or moved masks do not keep their decisions",()=>{
  const mask={kind:"black",uid:1,x:0,y:.3,endX:.5,endY:.6};
  assert.equal(decision({mask},[mask]),"採用");
  assert.equal(decision({mask},[]),"未判断");
  assert.equal(decision({mask},[{...mask,uid:2}]),"未判断");
  assert.equal(decision({mask},[{...mask,x:.1}]),"未判断");
  assert.equal(decision({excluded:true},[]),"対象外");
});
test("P24 merge partial OCR/text overlaps conservatively and keep disjoint entries",()=>{
  const common={page:1,text:"fixture"};
  const [merged,separate]=combine([
    {...common,reason:"名簿",box:{x:.1,y:.1,w:.3,h:.1}},
    {...common,reason:"電話番号",box:{x:.3,y:.12,w:.2,h:.08}},
    {...common,reason:"メール",box:{x:.6,y:.12,w:.2,h:.08}}
  ]);
  assert.deepEqual(merged.box,{x:.1,y:.1,w:.4,h:.1});
  assert.match(merged.reason,/名簿/);
  assert.match(merged.reason,/電話番号/);
  assert.equal(separate.reason,"メール");
});
