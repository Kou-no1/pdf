import test from "node:test";
import assert from "node:assert/strict";
import {parseRoster} from "../individual/roster.mjs";
import {assign,exclusions,swap,validate} from "../individual/plan.mjs";
import {ready,checkBudget} from "../individual/export.mjs";

const rows=Array.from({length:35},(_,n)=>({id:String(n+1).padStart(2,"0"),name:"見本"}));
const options={rows,total:70,step:2,excluded:[],withName:false,dpi:150};
const pattern=assign(options);

test("A20–A21 / each target page appears once, rejecting a short or extra page",()=>{
  assert.deepEqual(pattern.people.flatMap(p=>p.pages),Array.from({length:70},(_,i)=>i+1));
  assert.throws(()=>assign({...options,total:69}),/不足/);
  assert.throws(()=>assign({...options,total:71}),/多く/);
  const cover=assign({...options,total:71,excluded:exclusions("1",71)});
  assert.deepEqual(cover.people[34].pages,[70,71]);
  assert.throws(()=>exclusions("1-2,2",71),/重複/);
  assert.throws(()=>exclusions("5-1",71),/範囲/);
  assert.throws(()=>exclusions("0",71),/範囲/);
  assert.throws(()=>exclusions("1-72",71),/範囲/);
  assert.deepEqual(exclusions("３、１-２",71),[1,2,3]);
});

test("R2 / excludes only people manually marked absent",()=>{
  const roster=rows.map((r,i)=>({...r,absent:i===1||i===34}));
  const plan=assign({...options,rows:roster,total:66});
  assert.equal(plan.people.length,33);
  assert.equal(plan.people.some(p=>["02","35"].includes(p.id)),false);
  assert.deepEqual(plan.people[1].pages,[3,4]);
  assert.throws(()=>validate(plan,rows));
  assert.throws(()=>assign({...options,rows:roster,total:70}));
  assert.throws(()=>assign({...options,rows:[roster[1]]}));
});

test("A22 / fatal UTF-8, Shift_JIS, exact header aliases, quoted names, leading zeros",()=>{
  const utf=Buffer.from('\uFEFF番号,氏名\r\n ０１ ,"見本,あ"\r\n03,"見本,あ"\r\n');
  const {rows:parsed,encoding}=parseRoster(utf);
  assert.equal(encoding,"UTF-8");
  assert.deepEqual(parsed,[{id:"01",name:"見本,あ"},{id:"03",name:"見本,あ"}]);
  assert.equal(parseRoster("出席番号\n01").rows[0].id,"01");
  assert.deepEqual(parseRoster('氏名\t出席番号\n"見本""さん"\t002').rows,[{id:"002",name:'見本"さん'}]);
  const sjis=parseRoster(Buffer.from("94d48d862c8e8196bc0d0a30312c8ca9967b","hex"));
  assert.equal(sjis.encoding,"Shift_JIS");
  assert.equal(sjis.rows[0].name,"見本");
  assert.throws(()=>parseRoster(Buffer.from([129])),/文字コード/);
});

test("A23 / wrong delimiters, invalid rows or malformed quotes cannot silently drop students",()=>{
  for (const text of ["番号\n01\n1","出席番号,番号\n01,2","氏名\n見本","番号,名\n01,見本",
    "番号\t氏名\n01,見本","番号,氏名\n01\t見本","番号\n01\n\n02","番号\n01\n\n",
    "番号\n03x","番号\n123456789","番号\n①",'番号,氏名\n1,"見本\nさん"',
    '番号\n"01','番号\n"01"xyz','番号,氏名\n01','番号\n1,2','番号\n１\n01'])
    assert.throws(()=>parseRoster(text),/行目/);
  assert.throws(()=>parseRoster("番号\n1,機密氏名"),e=>!e.message.includes("機密氏名"));
});

test("A24 / correction is a permutation including explicitly excluded pages",()=>{
  const sheet=assign({...options,total:71,excluded:[1]});
  const swapped=swap(sheet,rows,"pages","1","70");
  assert.deepEqual(swapped.excluded,[70]);
  assert.deepEqual(swapped.people[34].pages,[1,71]);
  const exchanged=swap(swapped,rows,"people","01","35");
  assert.deepEqual(exchanged.people[0].pages,[1,71]);
  assert.deepEqual(sheet.people[0].pages,[2,3]);
  exchanged.people[0].pages[0]=70;
  assert.throws(()=>validate(exchanged,rows),/重複.*70.*欠落.*1/);
});

test("A25 / all recipients, proof counts, generation, ordering and filenames must match",()=>{
  const output=pattern.people.map(p=>({...p,bytes:new Uint8Array(2),checked:true,revision:1,proofCount:2}));
  ready(pattern,rows,output,1);
  for (const change of [{checked:false},{proofCount:1},{entry:"x.pdf"},{pages:[2,1]},{bytes:[]},{revision:0}])
    assert.throws(()=>ready(pattern,rows,[{...output[0],...change},...output.slice(1)],1));
  assert.throws(()=>ready(pattern,rows,output,2));
  assert.throws(()=>ready(pattern,rows,output.slice(1),1));
  assert.throws(()=>ready(pattern,rows,output.toReversed(),1));
});

test("A26 / no names by default, safe output even with path and HTML characters",()=>{
  const input={...options,total:2,rows:[{id:"08",name:"<img src=x>/../見本"}]};
  assert.equal(assign(input).people[0].entry,"個票_08.pdf");
  assert.doesNotMatch(assign({...input,withName:true}).people[0].entry,/[<>/]/);
  assert.throws(()=>assign({...input,withName:true,rows:[{id:"08",name:""}]}));
});

test("A28 / 100 MiB, 100 pages, 50 people, 1 MiB roster, 5 pages per person",()=>{
  checkBudget(100*1024**2);
  assert.throws(()=>checkBudget(100*1024**2+1));
  const data="番号\n"+Array.from({length:50},(_,i)=>i+1).join("\n");
  assert.throws(()=>parseRoster(data+"\n51"));
  const p=assign({...options,total:100,rows:parseRoster(data).rows});
  assert.equal(p.people.length,50);
  assert.throws(()=>assign({...options,total:101,excluded:Array.from({length:31},(_,n)=>n+71)}));
  assert.equal(assign({...options,total:100,step:5,rows:rows.slice(0,20)}).people.length,20);
  assert.throws(()=>assign({...options,step:6,total:6,rows:rows.slice(0,1)}));
  const max=Buffer.from(data.padEnd(1024**2-Buffer.byteLength(data)+data.length));
  assert.equal(parseRoster(max).rows.length,50);
  assert.throws(()=>parseRoster(Buffer.alloc(1024**2+1)),/1 MiB/);
});
