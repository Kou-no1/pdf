import test from "node:test";
import assert from "node:assert/strict";
import {region,paper,place,inspect,total,overlaps} from "../worksheet/core.mjs";

test("C06 erasures cover partial edge pixels, crops keep only contained pixels",()=>{
  const box={left:10.5,top:10.5,right:90.5,bottom:90.5};
  assert.deepEqual(region(box,100,100),{x:11,y:11,w:79,h:79});
  assert.deepEqual(region(box,100,100,true),{x:10,y:10,w:81,h:81});
});
test("P22 A4 safe area, empty pages and overlap checks",()=>{
  const a={x:10,y:10,w:190,h:277};
  const sheets=[{parts:[a]},{parts:[]}];
  assert.deepEqual(paper(false),{w:210,h:297});
  assert.deepEqual(paper(true),{w:297,h:210});
  assert.deepEqual(inspect(sheets),{cuts:[],empty:[2],cross:[]});
  a.w++;
  sheets[0].parts.push({...a});
  assert.deepEqual(inspect(sheets),{cuts:[1],empty:[2],cross:[1]});
  assert.equal(total(sheets),2);
});
test("P22 placements snap to the grid without stretching",()=>{
  const sheet={parts:[{x:10,y:10,w:60,h:20}]};
  const placed=place({w:90,ratio:.2},sheet);
  assert.equal(placed.w,90);
  assert.equal(placed.h,18);
  assert.equal(placed.x,70);
  assert.equal(placed.y,10);
  assert.ok(!overlaps(sheet.parts[0],placed));
});
