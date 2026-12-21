import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {chunks,change,documentBytes} from "./core.mjs";
const lib=createRequire(import.meta.url)("pdf-lib");
const items=[0,1,2].map(id=>({id,selected:id===1,turn:0}));
test("split keeps the trailing group",()=>assert.deepEqual(chunks(items,2).map(a=>a.length),[2,1]));
test("reject invalid split sizes",()=>{
  for(const n of [0,-1,4,NaN,1.2])assert.throws(()=>chunks(items,n));
});
test("delete preserves others, disallow empty",()=>{
  assert.deepEqual(change(items,"remove").map(p=>p.id),[0,2]);
  assert.throws(()=>change([items[1]],"remove"));
});
test("rotation wraps without mutating undo state",()=>{
  let list=items;
  for(let i=0;i<4;i++)list=change(list,"rotate");
  assert.deepEqual(list,items);
  assert.equal(items[1].turn,0);
});
test("retain existing page rotation and reorder actual PDF",async()=>{
  const src=await lib.PDFDocument.create();
  for(const w of [100,200,300])src.addPage([w,500]).setRotation(lib.degrees(90));
  const pages=change(change(items,"rotate"),"prev",1);
  const out=await lib.PDFDocument.load(await documentBytes(lib,src,pages));
  assert.deepEqual(out.getPages().map(p=>[p.getWidth(),p.getRotation().angle]),[[200,180],[100,90],[300,90]]);
  assert.equal(src.getPage(1).getRotation().angle,90);
});
