import test from "node:test";
import assert from "node:assert/strict";
import {createJob} from "../tools/job.mjs";
import {checkFormat} from "../tools/flatten.mjs";
import {makeSafeEntry,checkUnique} from "../tools/names.mjs";
import {normalizeBox,pixelRect} from "../tools/geometry.mjs";

test("A02–03 late completion after abort/replacement cannot publish",async()=>{
  const jobs=createJob();
  const a=jobs.begin();
  const late=Promise.resolve().then(()=>jobs.assertCurrent(a));
  jobs.invalidate();
  const b=jobs.begin();
  await assert.rejects(late,{name:"AbortError"});
  jobs.assertCurrent(b);
  jobs.dispose();
  assert.throws(()=>jobs.assertCurrent(b));
});
test("R1 forbid JPEG redaction and arbitrary output contexts",()=>{
  const paint=()=>{};
  checkFormat({purpose:"mark",dpi:180,format:"png",paint});
  for (const dpi of [150,120]) checkFormat({purpose:"individual",dpi,format:"jpeg"});
  assert.throws(()=>checkFormat({purpose:"mark",dpi:180,format:"jpeg",paint}));
  assert.throws(()=>checkFormat({purpose:"individual",dpi:150,format:"jpeg",paint}));
  assert.throws(()=>checkFormat({dpi:150,format:"jpeg"}));
});
test("A13 outward rounding and clamping in displayed space",()=>{
  assert.deepEqual(pixelRect(normalizeBox(1.5,.915,.095,.3),100,100),{x:9,y:30,w:91,h:62});
  assert.equal(normalizeBox(0,0,0,1),null);
});
test("A26 safe single-segment ZIP entry and canonical collisions",()=>{
  for (const name of ["CON","../../資料","..／＼名","a\u202Eexe","資".repeat(125)]) {
    const out=makeSafeEntry(name);
    assert.ok(out.length<=100 && Buffer.byteLength(out)<=200);
    assert.doesNotMatch(out,/[/\\\p{Cf}]|^CON\./u);
  }
  assert.equal(checkUnique(["Ａ.pdf","a.PDF"]),false);
});
