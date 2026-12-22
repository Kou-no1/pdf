import {test} from "node:test";
import assert from "node:assert/strict";
import {stampMark,fitStamp,localDate} from "../mark/stamps.mjs";
import {move} from "../mark/pen.mjs";
const sheet={width:300,height:180};
const defaults={x:.99,y:.99,size:60};

test("P19 local calendar date and fixed stamp date, invalid dates rejected",()=>{
  const clock=new Date(2028,1,29,0,3);
  const input={...defaults,stamp:"date",date:localDate(clock)};
  const m=stampMark(input,sheet);
  clock.setDate(1);
  input.date=localDate(clock);
  assert.equal(m.label,"2028/02/29");
  assert.throws(()=>stampMark({...input,date:"2027-02-29"},sheet));
});
test("P19 stamps fit the page and keep their proportions on resize and move",()=>{
  for(const stamp of ["確認","見ました","再提出"]) {
    const m=stampMark({...defaults,stamp},sheet);
    assert.equal(m.endX,1);assert.equal(m.endY,1);
    const resized=move(fitStamp(m,90,sheet),-2,-4);
    assert.equal(resized.x,0);
    assert.equal(resized.y,0);
    assert.equal(Math.round(resized.endX*sheet.width),90);
    assert.throws(()=>fitStamp(m,999,sheet));
  }
});
test("P19 signature snapshots are isolated from later strokes or clearing",()=>{
  const lines=[[{x:.1,y:.2},{x:.4,y:.9}]];
  const m=stampMark({...defaults,stamp:"sign",lines},sheet);
  lines[0][0].x=.5;
  lines.length=0;
  assert.equal(m.lines[0][0].x,.1);
  assert.throws(()=>stampMark({...defaults,stamp:"sign",lines},sheet));
});
