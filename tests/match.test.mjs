import test from "node:test";
import assert from "node:assert/strict";
import {compare,readings,agrees,samePaper,nextBatch,insideField} from "../individual/match.mjs";

const people=[{id:"01",name:"見本 あお"},{id:"02",name:"見本 きいろ"}];
const person=people[0];
function field(value,value2="",confidence=99) {
  return {ocr:readings([{text:value,source:"ocr",confidence}]),text:readings([{text:value2,source:"text"}])};
}
const decision=(id,name=field("見本あお"))=>compare(person,{id,name},people);

test("B07 distinguishes misplaced pages, multiple numbers, names and contradictory sources",()=>{
  assert.equal(decision(field("０１","01")),"一致候補");
  for (const pair of [["01","02"],["02","01"],["02"],["01 02"]]) assert.equal(decision(field(...pair)),"不一致");
  assert.equal(decision(field("01"),field("見本きいろ")),"不一致");
  assert.equal(agrees(person,"1",person.name,true),false);
  assert.equal(agrees(person,"01","別名",true),false);
  assert.ok(agrees(person,"01","見本あお",true));
});
test("B08 ambiguous values, same names, blank and low-confidence text always require manual checks",()=>{
  for(const item of [field("1"),field(""),field("01","",79),field("01","",null),field("","01")])
    assert.equal(decision(item),"要確認");
  assert.equal(compare(person,{id:field("01")},[...people,{id:"03",name:"見本あお"}]),"要確認");
  assert.equal(decision(field("01"),field("")),"要確認");
});
test("B07 ROI is valid only for the same paper, and filters out text beyond the chosen field",()=>{
  const paper={width:595,height:842,rotation:0};
  assert.ok(samePaper(paper,paper));
  assert.ok(!samePaper(paper,{...paper,width:600}));
  assert.ok(!samePaper(paper,{...paper,rotation:180}));
  const one={box:{x:.1,y:.1,w:.2,h:.2}};
  const spans=[one,{box:null},{box:{...one.box,x:.25}}];
  assert.deepEqual(insideField(spans,{x:0,y:0,w:.4,h:.4}),[one]);
});
test("B08 35 recipients are processed in explicit batches of 10,10,10,5",()=>{
  const results=Array(35).fill(null);
  for (const count of [10,10,10,5,0]) {
    const next=nextBatch(results);
    assert.equal(next.length,count);
    for (const i of next) results[i]={status:"要確認"};
  }
});
