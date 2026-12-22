import test from "node:test";
import assert from "node:assert/strict";
import {MiB,outputNames,validateFiles,validatePages,validateBudget,verify} from "../batch/core.mjs";

test("C04 quantity, file type and aggregate budgets",()=>{
  const file={size:5*MiB,name:"見本.pdf",type:"application/pdf"};
  const ten=Array(10).fill(file);
  validateFiles(ten);
  assert.throws(()=>validateFiles([...ten,file]));
  assert.throws(()=>validateFiles([{...file,type:"application/zip"}]));
  assert.throws(()=>validateFiles([{...file,name:"x.zip"}]));
  assert.throws(()=>validateFiles([{...file,size:50*MiB+1}]));
  validatePages([{pages:50},{pages:50}]);
  assert.throws(()=>validatePages([{pages:51}]));
  assert.throws(()=>validatePages([{pages:50},{pages:50},{pages:1}]));
  validateBudget(100*MiB);
  assert.throws(()=>validateBudget(100*MiB+1));
});

test("C04 duplicate source names get distinct prefixes, collisions are still rejected",()=>{
  const files=[{name:"A.pdf"},{name:"A.pdf"}];
  assert.deepEqual(outputNames(files,true),["001_A.pdf","002_A.pdf"]);
  assert.deepEqual(outputNames(files,false),["001.pdf","002.pdf"]);
  const one={pages:1,state:"success",name:"001.pdf",data:new Uint8Array(1)};
  assert.throws(()=>verify([one,{...one,name:"001.PDF"}],true),/重複/);
  assert.throws(()=>verify([one,{...one,state:"wait"}],true));
});

test("C04 exclusions and unmet sizes demand separate approval",()=>{
  const ok={pages:1,state:"success",name:"001.pdf",data:new Uint8Array(1)};
  const over={...ok,name:"002.pdf",state:"over"},bad={pages:0,state:"fail"};
  assert.throws(()=>verify([ok,over,bad],false));
  assert.deepEqual(verify([ok,over,bad],true),[ok]);
  over.approved=true;
  assert.throws(()=>verify([ok,over,bad],false));
  assert.deepEqual(verify([ok,over,bad],true),[ok,over]);
  assert.throws(()=>verify([bad],true));
});
