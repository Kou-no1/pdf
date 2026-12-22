import test from "node:test";
import assert from "node:assert/strict";
import {points,tally} from "../mark/score.mjs";
import {history} from "../mark/pen.mjs";

function grade(number,symbol,partial,full=10) {
  const uid="score-"+number;
  return {uid,batch:uid,grade:{number,symbol,earned:points(full,symbol,partial),full}};
}

test("P23 配点と問題数の両端、△は明示された中間点のみ",()=>{
  for(const n of [-1,0,1.5,101,NaN,Infinity]){
    assert.throws(()=>points(n,"○"));
    assert.throws(()=>tally(n,[[]]));
  }
  for(const n of [0,1,undefined,NaN])assert.throws(()=>points(1,"△",n));
  for(const n of [0,10,11,4.5,undefined,NaN])assert.throws(()=>points(10,"△",n));
  assert.equal(points(2,"△",1),1);
  assert.equal(points(1,"○"),1);
  assert.equal(points(100,"×"),0);
  assert.throws(()=>points(10,""));
  assert.equal(tally(1,[[grade(1,"×")]]).total,0);
  const max=Array.from({length:100},(_,i)=>grade(i+1,"○",null,100));
  assert.equal(tally(100,[max]).total,10000);
});

test("C07 採点の置換、削除、元に戻す、やり直しで合計を同期",()=>{
  const pages=[[{uid:1,kind:"stamp"}],[{uid:2,kind:"black"}]];
  const h=history(pages[0]);
  const total=()=>tally(3,pages).total;
  h.put(grade(1,"○"));
  h.put(grade(2,"△",4));
  assert.equal(total(),null);
  history(pages[1]).put(grade(3,"×"));
  assert.equal(total(),14);
  h.put(grade(2,"△",4));
  assert.equal(total(),14);
  h.put(grade(2,"○"));
  assert.equal(total(),20);
  h.undo();
  assert.equal(total(),14);
  h.put(null,"score-2");
  assert.equal(total(),null);
  h.undo();
  assert.equal(total(),14);
  h.redo();
  assert.equal(total(),null);
  h.discard("score-2");
  pages[1].push(grade(2,"△",4));
  assert.equal(total(),14);
  assert.equal(pages[0][0].kind,"stamp");
});

test("P23 範囲外・重複・印と点の不一致は合計を確定させない",()=>{
  assert.throws(()=>tally(1,[[grade(2,"×")]]));
  assert.throws(()=>tally(2,[[grade(1,"○")],[grade(1,"×")]]));
  const m=grade(1,"○");
  m.grade.earned=0;
  assert.throws(()=>tally(1,[[m]]));
});
