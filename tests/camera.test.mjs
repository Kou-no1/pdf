import assert from "node:assert/strict";
import test from "node:test";
import {size,validatePhoto} from "../photos/camera.mjs";

test("B09 camera accepts 25 million pixels and downsizes long side to 3000",()=>{
  assert.deepEqual(size(5000,5000),{width:3000,height:3000});
  assert.deepEqual(size(6000,4000),{width:3000,height:2000});
  assert.deepEqual(size(4000,6000),{width:2000,height:3000});
  assert.deepEqual(size(320,180),{width:320,height:180});
  assert.throws(()=>size(5000,5001),/2500万/);
});
test("B09 oversized JPEG/PNG headers rejected before decode",async()=>{
  const png=new Uint8Array(24);
  png.set([137,80,78,71,13,10,26,10]);
  const v=new DataView(png.buffer);
  v.setUint32(16,5000);v.setUint32(20,5001);
  await assert.rejects(validatePhoto(new Blob([png])),/2500万/);
  const jpeg=Uint8Array.of(255,216,255,192,0,11,8,19,136,19,137,1);
  await assert.rejects(validatePhoto(new Blob([jpeg])),/2500万/);
  await assert.rejects(validatePhoto(new Blob(["ftypheic"])),/HEIC/);
});
