import test from "node:test";
import assert from "node:assert/strict";
import {blackBox,sameSheet,discardCopies} from "../mark/core.mjs";
const size={width:72,height:144,rotation:90};

test("P11 reverse drag with mm allowance expands and clamps to visible box",()=>{
  const m=blackBox({x:.99,y:.7,endX:.2,endY:.1},size,2.54);
  assert.equal(m.endX,1);
  assert.ok(Math.abs(m.x-.1)<1e-10 && Math.abs(m.y-.05)<1e-10 && Math.abs(m.endY-.75)<1e-10);
  assert.throws(()=>blackBox({...m,x:m.endX},size,3));
  assert.throws(()=>blackBox(m,size,5.01));
  assert.throws(()=>blackBox({...m,y:NaN},size));
});

test("P11 match displayed dimensions and rotation; undo only one batch",()=>{
  assert.ok(sameSheet(size,{...size,width:71.5,height:144.5}));
  assert.ok(!sameSheet(size,{...size,height:144.51}));
  assert.ok(!sameSheet(size,{...size,rotation:270}));
  assert.deepEqual(discardCopies([[{uid:1}],[{batch:2},{batch:3}]],2),[[{uid:1}],[{batch:3}]]);
});
