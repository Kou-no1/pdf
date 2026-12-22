import test from "node:test";
import assert from "node:assert/strict";
import {wrapEnd,columns,dimensions,chargePixels,chargeBytes} from "../word/layout.mjs";
import {resolveStyle} from "../word/styles.mjs";

test("C02 Japanese breaks and unequal column widths preserve text",()=>{
  const rows=txt=>{
    const glyphs=Array.from(txt,text=>({text,width:1}));
    const lines=[];
    for(let i=0;i<glyphs.length;) {
      const end=wrapEnd(glyphs,i,3);
      lines.push(glyphs.slice(i,end).map(g=>g.text).join(""));
      i=end;
    }
    assert.equal(lines.join(""),txt);
    return lines;
  };
  assert.deepEqual(rows("質問「答え」"),["質問","「答","え」"]);
  assert.deepEqual(rows("ある日、"),["ある","日、"]);
  assert.deepEqual(columns(400,[1200,3600],2),[100,300]);
  assert.deepEqual(columns(400,[],2),[200,200]);
  assert.throws(()=>columns(400,[5,395],2));
});

test("C03 inheritance resolves parent overrides, rejects hidden, cycles and depth 17",()=>{
  const defs=new Map([["s1",{props:{bold:true,color:"red"}}]]);
  for(let i=2;i<=17;i++) defs.set("s"+i,{parent:"s"+(i-1),props:{color:"blue"}});
  assert.deepEqual(resolveStyle(defs,"s16"),{bold:true,color:"blue"});
  assert.throws(()=>resolveStyle(defs,"s17"),/16段/);
  defs.get("s1").parent="s2";
  assert.throws(()=>resolveStyle(defs,"s2"),/循環/);
  defs.get("s1").props.hidden=true;
  assert.throws(()=>resolveStyle(defs,"s2"),/非表示/);
});

test("C03 image header inspection and cumulative resource limits",()=>{
  assert.deepEqual(dimensions(Uint8Array.of(255,216,255,192,0,8,8,1,244,2,88,3)),[600,500]);
  assert.throws(()=>dimensions(Uint8Array.of(255,216,255,192,0,8)));
  const budget={};
  for(let i=0;i<4;i++) chargePixels(budget,5000,5000);
  assert.throws(()=>chargePixels(budget,1,1),/合計/);
  assert.throws(()=>chargePixels({},5000,5001),/2500万/);
  assert.throws(()=>chargePixels({},12001,1),/12000/);
  for(let i=0;i<10;i++) chargeBytes(budget,10*1024**2);
  assert.throws(()=>chargeBytes(budget,1),/100 MiB/);
});
