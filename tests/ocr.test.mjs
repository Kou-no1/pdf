import test from "node:test";
import assert from "node:assert/strict";
import {groupLines} from "../docx/correction.mjs";
import {startOCR} from "../docx/ocr.mjs";
import {parseTsv} from "../tools/layout.mjs";

test("B03 layout preserves TSV lines, origin, reading order and confidence",()=>{
  const words=[
    [5,1,1,1,1,1,10,20,5,15,80,"日"],
    [5,1,1,1,1,2,15,20,5,15,99,"本"],
    [5,1,1,1,2,1,10,40,10,15,79,"語"],
    [5,1,2,1,1,1,90,40,20,15,-1,"欄外"]
  ].map(row=>row.join("\t")).join("\n");
  const lines=groupLines(parseTsv(words,{width:100,height:200,page:3}));
  assert.deepEqual(lines.map(line=>line.text),["日本","語","欄外"]);
  assert.deepEqual(lines.map(line=>line.uncertain),[false,true,true]);
  assert.equal(lines[0].boxes[0].y,.1);
  assert.equal(lines[0].boxes[1].x,.15);
  assert.deepEqual(lines[2].boxes,[]);
});

function fakeOCR(t) {
  const stat={created:0,fetches:0,closed:0,requests:0,hang:false};
  const previous=globalThis.Worker;
  t.after(()=>{if(previous) globalThis.Worker=previous; else delete globalThis.Worker;});
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    assert.match(url,/^https:\/\/cdn\.jsdelivr\.net\/npm\//);
    assert.ok(options.integrity.startsWith("sha384-"));
    assert.equal(options.credentials,"omit");
    stat.fetches++;
    return {ok:true,arrayBuffer:async()=>new ArrayBuffer(2)};
  });
  globalThis.Worker=class {
    constructor(){stat.created++;}
    postMessage(payload){
      if (stat.hang) return;
      if (!payload.script) stat.requests++;
      queueMicrotask(()=>this.onmessage?.({data:{text:"日 本",tsv:"行\t位置"}}));
    }
    terminate(){stat.closed++;}
  };
  return stat;
}

test("B04 one worker and one dictionary per ten-page batch, dispose on end or cancel",async t=>{
  const stat=fakeOCR(t);
  const controller=new AbortController();
  const recognize=await startOCR(controller.signal);
  for(let i=0;i<10;i++) assert.equal(await recognize(new Uint8Array(5),"layout"),"行\t位置");
  assert.deepEqual(stat,{created:1,fetches:2,closed:0,requests:10,hang:false});
  controller.abort();
  assert.equal(stat.closed,1);
  const other=new AbortController();
  const retry=await startOCR(other.signal,true);
  assert.equal(await retry(new Uint8Array(3),"words"),"行\t位置");
  assert.equal(await retry(new Uint8Array(3),"cell"),"日本");
  assert.equal(await retry(new Uint8Array(3)),"日本");
  stat.hang=true;
  const pending=retry(new Uint8Array(4),"layout");
  other.abort();
  await assert.rejects(pending);
  assert.equal(stat.closed,2);
  assert.equal(stat.fetches,4);
});

test("B04 stalled request closes worker at 90 seconds, before any further task",async t=>{
  const stat=fakeOCR(t);
  const controller=new AbortController();
  const recognize=await startOCR(controller.signal);
  t.mock.timers.enable({apis:["setTimeout"]});
  stat.hang=true;
  const pending=recognize(new Uint8Array(1),"layout");
  t.mock.timers.tick(89999);
  assert.equal(stat.closed,0);
  t.mock.timers.tick(1);
  await assert.rejects(pending);
  assert.equal(stat.closed,1);
  await assert.rejects(recognize(new Uint8Array(1),"layout"));
  controller.abort();
  assert.equal(stat.closed,1);
});
