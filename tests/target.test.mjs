import test from "node:test";
import assert from "node:assert/strict";
import {chooseTarget,decimalMB,parseTargetMB} from "../print/target.mjs";

function decide(sizes,opts={}) {
  let next=0;
  return chooseTarget({targetBytes:2000000,sourceBytes:2500000,modified:false,
    signal:new AbortController().signal,build:async()=>{
      const byteLength=sizes[next++];
      if (byteLength instanceof Error) throw byteLength;
      return byteLength===null ? null : {byteLength};
    },...opts});
}

test("A09 / R5 decimal MB rounds up while byte comparisons stay exact",async()=>{
  assert.equal(decimalMB(2000000),"2.00 MB");
  assert.equal(decimalMB(2000001),"2.01 MB");
  assert.equal(decimalMB(1),"0.01 MB");
  assert.equal(decimalMB(50000000),"50.00 MB");
  for(let i=1;i<=500;i++) assert.equal(parseTargetMB(i/10),i*100000);
  for(const invalid of ["",0,-1,0.01,1.25,50.1,NaN,Infinity,".15","2 MB"])
    assert.equal(parseTargetMB(invalid),null);
  assert.equal((await decide([2000000])).met,true);
  assert.equal((await decide([2000001,2000001,2000001])).met,false);
});

test("A10 / R5 stop at first hit; smallest of non-monotone attempts if unmet",async()=>{
  const result=await decide([2400000,2100000,2300000]);
  assert.deepEqual(result.attempts.map(a=>a.mode),["normal","medium","small"]);
  assert.equal(result.data.byteLength,2100000);
  assert.equal(result.met,false);
  assert.equal((await decide([null,1900000,1600000])).attempts.length,2);
  assert.equal(await decide([null,null,null]),null);
});

test("A11 / R5 prefer untouched original or vector layout, abort on failure",async()=>{
  assert.equal((await decide([1],{sourceBytes:1})).mode,"original");
  assert.equal((await decide([1],{sourceBytes:1,rebuild:true})).mode,"normal");
  assert.equal((await decide([2],{sourceBytes:1,modified:true})).mode,"none");
  const result=await decide([3000000,2500000,2400000,1900000],{modified:true});
  assert.deepEqual(result.attempts.map(a=>a.mode),["none","normal","medium","small"]);
  await assert.rejects(decide([new Error("broken")]),/broken/);
  const ctrl=new AbortController();
  await assert.rejects(decide([],{signal:ctrl.signal,build:()=>{ctrl.abort();return {byteLength:1};}}),
    {name:"AbortError"});
});
