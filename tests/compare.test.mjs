import test from "node:test";
import assert from "node:assert/strict";
import {align,insertGap,frame,diffRows,describe} from "../compare/core.mjs";

test("C01 insert gaps without changing the order of either document",()=>{
  const pairs=align(2,3);
  assert.deepEqual(pairs,[[1,1],[2,2],[null,3]]);
  assert.deepEqual(insertGap(pairs,1,0),[[1,1],[null,2],[2,3]]);
  assert.deepEqual(insertGap(align(3,2),1,1),[[1,1],[2,null],[3,2]]);
  assert.deepEqual(pairs,align(2,3));
  assert.throws(()=>insertGap(pairs,2,0));
  assert.equal(describe([null,2],{}),"追加");
  assert.equal(describe([2,null],{}),"削除");
});

test("C01 RGB threshold is inclusive but exact matches never count",()=>{
  const a=[0,0,0,255, 50,40,30,255, 0,0,0,255];
  const b=[0,0,0,0, 50,8,30,255, 0,0,31,255];
  const flags=new Uint8Array(6);
  assert.equal(diffRows(a,b,3,100,32,flags),1);
  assert.deepEqual([...flags],[0,0,0,0,0,1]);
  assert.equal(diffRows(a,b,3,0,0,flags),2);
  assert.equal(diffRows(a,a,3,0,0,flags),0);
});

test("C01 compare rotated page boxes on a common 120 dpi plane bounded to 6 MP",()=>{
  const first=frame([{width:600,height:300},{width:400,height:500}]);
  assert.equal(first.scale,120/72);
  assert.equal(first.sizeDiff,true);
  assert.match(describe([1,1],{count:0,sizeDiff:true}),/用紙サイズ違い/);
  const large=frame([{width:6000,height:9000},{width:9000,height:6000}]);
  assert.ok(large.width*large.height<=6000000);
  assert.ok(Math.max(large.width,large.height)<=3600);
  assert.equal(frame([{width:595,height:842},null]).sizeDiff,false);
});
