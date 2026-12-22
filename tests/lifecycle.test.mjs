import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {runInNewContext} from "node:vm";

const source=file=>readFileSync(new URL("../"+file,import.meta.url),"utf8");
const scope="https://example.test/pdf/";

// Run two actual sw.js versions in separate globals sharing the same CacheStorage.
function worker(caches,version,missing) {
  const events={}, requests=[];
  const self={
    registration:{scope},
    release:{version,files:["index.html","tools/io.mjs"].map(path=>[path,"sha256-fixture"])},
    addEventListener(type,listener){ events[type]=listener; },
    clients:{claim(){},matchAll:async()=>[]}
  };
  runInNewContext(source("sw.js"),{
    URL,self,caches,importScripts:path=>assert.equal(path,"./offline-assets.js"),
    fetch:async(url,options)=>{
      requests.push({url,options});
      return {ok:url!==scope+missing,redirected:false,version};
    }
  });
  return {
    requests,
    lifecycle(type){
      let waited;
      events[type]({waitUntil(value){waited=value;}});
      assert.ok(waited);
      return waited;
    },
    read(path,method="GET",range=false) {
      let responded;
      const request={url:scope+path,method,headers:new Headers(range?{Range:"bytes=0-5"}:{})};
      events.fetch({request,respondWith(value){responded=value;}});
      return responded;
    }
  };
}

test("A06 failed update leaves every old resource available; only a successful activation retires it",async()=>{
  const store=new Map();
  const caches={
    async open(name){
      if (!store.has(name)) store.set(name,new Map());
      const entries=store.get(name);
      return {put:(url,value)=>entries.set(url,value),match:url=>entries.get(url)};
    },
    keys:async()=>Array.from(store.keys()),
    delete:async name=>store.delete(name)
  };
  const old=worker(caches,"old");
  await old.lifecycle("install");
  await old.lifecycle("activate");
  const [oldName]=await caches.keys();
  const failed=worker(caches,"new","tools/io.mjs");
  await assert.rejects(failed.lifecycle("install"));
  assert.equal(failed.requests.filter(r=>r.url===scope+"tools/io.mjs").length,3);
  assert.ok(store.has(oldName));
  assert.equal((await old.read("")).version,"old");
  assert.equal((await old.read("tools/io.mjs")).version,"old");
  assert.equal(old.requests.length,2,"old resources must work offline without fallback requests");
  for (const {options} of old.requests) {
    assert.equal(options.integrity,"sha256-fixture");
    assert.equal(options.credentials,"omit");
    assert.equal(options.referrerPolicy,"no-referrer");
  }
  assert.equal(old.read("index.html?name=fixture"),undefined);
  assert.equal(old.read("index.html","POST"),undefined);
  assert.equal(old.read("tools/io.mjs","GET",true),undefined);
  assert.equal(old.read("fixture.pdf"),undefined);
  assert.equal(old.read("unlisted.js"),undefined);
  const next=worker(caches,"new");
  await next.lifecycle("install");
  assert.ok(store.has(oldName));
  await next.lifecycle("activate");
  assert.equal(store.has(oldName),false);
  assert.equal((await next.read("")).version,"new");
  assert.equal((await next.read("tools/io.mjs")).version,"new");
});

function tab(hash="") {
  const timers=new Map(),channels=[],buttons=[],events={},opened=[];
  const inputs=[{type:"file"},{type:"text"},{type:"password"},{tagName:"TEXTAREA"}];
  inputs.forEach(field=>field.value="fixture");
  const status={}, body={};
  const location={hash,pathname:"/pdf/mark/",search:"",reload(){location.reloaded=true;}};
  let now=0;
  class Channel {
    sent=[];
    constructor(token) {this.token=token;channels.push(this);}
    postMessage(data) {assert.ok(!this.closed);this.sent.push(data);}
    close() {this.closed=true;}
    deliver(data) {if (!this.closed) this.onmessage({data});}
  }
  const context={
    Date:{now:()=>now},File,crypto:{randomUUID},location,BroadcastChannel:Channel,
    history:{replaceState(_s,_t,url){assert.equal(url,location.pathname);location.hash="";}},
    document:{
      body,createElement:()=>({dataset:{}}),querySelectorAll:()=>inputs,
      getElementById:id=>id==="next"?{append:el=>buttons.push(el)}:status
    },
    addEventListener(type,fn){(events[type]??=[]).push(fn);},
    removeEventListener(type,fn){events[type]=events[type].filter(listener=>listener!==fn);},
    setTimeout(fn,delay){timers.set(fn,now+delay);return fn;},
    clearTimeout(fn){timers.delete(fn);},
    open(...args){opened.push(args);}
  };
  context.window=context;
  runInNewContext(source("transfer.js"),context);
  return {
    transfer:context.ToolboxTransfer,buttons,location,inputs,body,channels,opened,status,
    dispatch(type,data={}) {for(const fn of events[type]??[])fn(data);},
    listeners(type){return events[type]?.length??0;},
    click(target){buttons.find(b=>b.dataset.target===target).onclick();return channels.at(-1);},
    suspend(ms){now+=ms;},
    advance(ms){now+=ms;for(const [fn,due] of timers)if(due<=now){timers.delete(fn);fn();}}
  };
}
const fixture=()=>new File(["synthetic"],"fixture.pdf",{type:"application/pdf"});

test("A08 send only once to the selected tool within 30 seconds; suppress obsolete messages",()=>{
  const sender=tab();
  const file=fixture();
  sender.transfer.buttons("print",()=>[file]);
  const first=sender.click("mark");
  assert.match(first.token,/^transfer-[0-9a-f-]{36}$/);
  assert.deepEqual(sender.opened[0],["../mark/#"+first.token,"_blank","noopener,noreferrer"]);
  first.deliver("pages");
  assert.equal(first.sent.length,0);
  sender.advance(29999);
  first.deliver("mark");
  assert.equal(first.sent[0].files[0],file);
  assert.equal(first.sent[0].tool,"mark");
  assert.ok(first.closed);
  first.deliver("mark");
  assert.equal(first.sent.length,1);

  const paused=sender.click("mark");
  sender.suspend(30001);
  paused.deliver("mark");
  assert.equal(paused.sent.length,0);
  const stale=sender.click("mark");
  assert.notEqual(stale.token,first.token);
  sender.advance(30000);
  const changed=sender.click("mark");
  sender.transfer.invalidate();
  const replaced=sender.click("mark");
  const hidden=sender.click("mark");
  sender.dispatch("pagehide");
  for(const ch of [stale,changed,replaced,hidden]) {
    assert.ok(ch.closed);
    ch.deliver("mark");
    assert.equal(ch.sent.length,0);
  }
});

test("A08 recipient removes the handle, rejects wrong, invalid or late data, accepts one PDF",()=>{
  for(const [message,accepted] of [
    [{tool:"pages",files:[fixture()]},0],
    [{tool:"mark",files:[fixture(),fixture()]},0],
    [{tool:"mark",files:[new File(["non-pdf"],"fixture.csv",{type:"text/csv"})]},0],
    [{tool:"mark",files:[new File([],"empty.pdf",{type:"application/pdf"})]},0],
    [{tool:"mark",files:[fixture()]},1],
    [null,0]
  ]) {
    const recipient=tab("#transfer-"+randomUUID()), loaded=[];
    recipient.transfer.receive("mark",files=>loaded.push(files));
    assert.equal(recipient.location.hash,"");
    const [ch]=recipient.channels;
    assert.deepEqual(ch.sent,["mark"]);
    if (message) ch.deliver(message);
    else recipient.advance(30000);
    assert.ok(ch.closed);
    ch.deliver({tool:"mark",files:[fixture()]});
    assert.equal(loaded.length,accepted);
  }
});

test("A08 manual selection or drop cancels pending receipt and ignores queued data and timeout",()=>{
  for(const action of ["change","drop","invalidate"]) {
    const receiver=tab("#transfer-"+randomUUID());
    receiver.transfer.receive("individual",()=>assert.fail("late PDF replaced the manual selection"));
    const [channel]=receiver.channels;
    const queued=channel.onmessage;
    receiver.dispatch("change",{target:{type:"checkbox"}});
    receiver.dispatch("drop",{dataTransfer:{files:[]}});
    assert.ok(!channel.closed);
    if (action==="change") receiver.dispatch("change",{target:{type:"file",files:[fixture()]}});
    if (action==="drop") receiver.dispatch("drop",{dataTransfer:{files:[fixture()]}});
    if (action==="invalidate") receiver.transfer.invalidate();
    assert.ok(channel.closed);
    assert.equal(receiver.listeners("change"),0);
    assert.equal(receiver.listeners("drop"),0);
    queued({data:{tool:"individual",files:[fixture()]}});
    receiver.advance(30001);
    assert.equal(receiver.status.textContent,undefined);
  }
});

test("A08 history restore purges input and closes pending receive before reloading",()=>{
  const receiver=tab("#transfer-"+randomUUID());
  receiver.transfer.receive("mark",()=>assert.fail("stale receipt"));
  receiver.dispatch("pageshow",{persisted:false});
  assert.ok(!receiver.location.reloaded);
  receiver.dispatch("pagehide");
  assert.ok(receiver.inputs.every(input=>input.value===""));
  assert.ok(receiver.channels[0].closed);
  receiver.dispatch("pageshow",{persisted:true});
  assert.ok(receiver.location.reloaded);
});

test("C08 prohibit receiving-only, comparison and archive senders, and reject stale/multiple payloads",()=>{
  for(const source of ["individual","compare","batch"]){
    const sender=tab();
    sender.transfer.buttons(source,()=>[fixture()]);
    assert.equal(sender.buttons.length,0);
  }
  for(const files of [null,[],[fixture(),fixture()],[new File(["PK"],"test.zip",{type:"application/zip"})]]){
    const sender=tab();
    sender.transfer.buttons("pages",()=>files);
    sender.click("mark");
    assert.equal(sender.opened.length,0);
    assert.equal(sender.channels.length,0);
  }
});

test("C08 keep all fourteen tools in the catalog and offline release without test assets",()=>{
  const self={};
  runInNewContext(source("offline-assets.js"),{self});
  const files=new Set(self.release.files.map(([name])=>name));
  assert.equal(files.size,self.release.files.length);
  const cards=Array.from(source("index.html").matchAll(/href="\.\/(\w+)\/" class="tool /g),m=>m[1]);
  assert.equal(cards.length,14);
  for (const id of ["image","merge","pages","word","docx","photos","print","mark","excel","scan","individual","compare","batch","worksheet"]) {
    assert.ok(cards.includes(id));
    assert.ok(files.has(id+"/index.html"));
    assert.ok(source(id+"/index.html").includes("../transfer.js"));
  }
  for (const name of files) {
    assert.doesNotMatch(name,/(?:^|\/)tests?\/|\.test\.|\.pdf$|\.zip$|\.csv$|\.docx$/i);
  }
});
