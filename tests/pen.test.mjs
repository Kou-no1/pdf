import test from "node:test";
import assert from "node:assert/strict";
import {history,pushPoint,hit,move,bounds} from "../mark/pen.mjs";

const box={width:200,height:100,ptWidth:200};
const pen={uid:1,kind:"ink",x:.1,y:.3,endX:.2,endY:.7,points:[{x:.1,y:.3},{x:.5,y:.5},{x:.2,y:.7}]};
test("P12 point filtering and per-page/per-stroke guards",()=>{
  const points=[];
  assert.ok(pushPoint(points,{x:0,y:0},box,99999));
  assert.ok(pushPoint(points,{x:.001,y:0},box,99999));
  assert.equal(points.length,1);
  assert.equal(pushPoint(points,{x:.01,y:0},box,99999),false);
  const line=Array(4096).fill({x:0,y:0});
  assert.equal(pushPoint(line,{x:1,y:1},box,0),false);
});
test("P12 frontmost selectable annotation, ink geometry, redaction exclusion",()=>{
  const frame={uid:2,kind:"rect",x:.1,y:.3,endX:.5,endY:.7};
  const mask={...frame,kind:"black",uid:3};
  assert.equal(hit([pen,frame,mask],pen.points[0],box),frame);
  assert.equal(hit([pen,frame,mask],{x:.3,y:.4},box),pen);
  assert.equal(hit([mask],pen.points[0],box),undefined);
  const m=move(pen,1,-1);
  assert.equal(bounds(m).endX,1);
  assert.equal(bounds(m).y,0);
  assert.equal(pen.points[0].x,.1);
});
test("P12 reversible edits with independent, bounded history and copy removal",()=>{
  const marks=[];
  const h=history(marks);
  h.put(pen);
  h.put({...pen,uid:2,batch:1});
  h.put(move(marks[1],.1,0));
  h.undo();
  h.discard(1);
  assert.ok(!h.canRedo);
  assert.deepEqual(marks,[pen]);
  h.put(null,1);
  h.undo();
  assert.deepEqual(marks,[pen]);
  for(let i=1;i<=40;i++)h.put({...pen,uid:i});
  assert.ok(!h.canRedo);
  for(let i=0;i<40;i++)h.undo();
  assert.equal(marks.length,10);
  assert.ok(!h.canUndo);
});
