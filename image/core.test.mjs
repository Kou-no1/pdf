import test from "node:test";
import assert from "node:assert/strict";
import {parsePages,fitPage,cropBounds,safeBase,outputName} from "./core.mjs";
test("full-width, range, duplicate and sorting",()=>assert.deepEqual(parsePages("５、１〜３, 2",8),[1,2,3,5]));
test("single page and duplicates",()=>assert.deepEqual(parsePages("1,1,3-3",3),[1,3]));
for(const s of ["","0","4","3-1","1,,2","1.5","1-","1e2"])test("reject "+JSON.stringify(s),()=>assert.throws(()=>parsePages(s,3)));
test("requested dpi",()=>assert.equal(fitPage(612,792,216).width,1836));
test("pixel and side caps",()=>{for(const [w,h] of [[20000,18000],[1000000,1],[1,1000000],[10000,10000]]){const f=fitPage(w,h,300);assert.ok(f.width*f.height<=16000000&&f.width<=6000&&f.height<=6000&&f.limited)}});
test("blank page unchanged",()=>assert.deepEqual(cropBounds(new Uint8Array(64).fill(255),4,4,0),{x:0,y:0,w:4,h:4}));
test("crop pixel and clamp padding",()=>{const a=new Uint8Array(64).fill(255);a[(1*4+2)*4]=0;assert.deepEqual(cropBounds(a,4,4,0),{x:2,y:1,w:1,h:1});assert.deepEqual(cropBounds(a,4,4,3),{x:0,y:0,w:4,h:4})});
test("transparent page unchanged",()=>assert.deepEqual(cropBounds(new Uint8Array(64),4,4,0),{x:0,y:0,w:4,h:4}));
test("safe filename",()=>assert.equal(safeBase("../a:b.PDF"),"_a_b"));
test("numbering and format",()=>assert.equal(outputName("教材",3,102,"jpeg"),"教材_003.jpg"));

test("reject excessive range",()=>assert.throws(()=>parsePages("1-100000000",100000000)));
test("reject combined excessive range",()=>assert.throws(()=>parsePages("1-300,400-700",1000)));
