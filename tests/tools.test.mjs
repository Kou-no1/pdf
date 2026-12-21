import test from "node:test";
import assert from "node:assert/strict";
import {sheet,slot,placement} from "../print/core.mjs";
import {grid,table,words,column,workbook} from "../excel/core.mjs";
import {correction} from "../docx/deskew.mjs";
import JSZip from "jszip";

test("A3 two-up and A4 four-up place pages left to right, top to bottom",()=>{
  assert.deepEqual(sheet("two"),[1190.55,841.89]);
  const [w,h]=sheet("four");
  const boxes=[0,1,2,3].map(i=>slot("four",i,w,h,400,300,true));
  assert.ok(boxes[0].x<boxes[1].x && boxes[0].y>boxes[2].y);
  assert.ok(boxes.every(b=>b.y>=25 && b.x+b.width<=w && b.y+b.height<=h));
});

test("rotation preserves the visible slot and handles negative angles",()=>{
  const box={x:10,y:20,width:300,height:400};
  assert.deepEqual(placement(box,90),{x:10,y:420,width:400,height:300});
  assert.deepEqual(placement(box,-90),placement(box,270));
  assert.deepEqual(placement(box,180),{...box,x:310,y:420});
});

function paper() {
  const width=800,height=400,data=new Uint8Array(width*height*4).fill(255);
  const dot=(x,y)=>data.fill(0,(y*width+x)*4,(y*width+x)*4+3);
  return {data,width,height,dot};
}
test("deskew detects a tilted scan and leaves a blank page alone",()=>{
  const sample=paper();
  assert.equal(correction(sample),0);
  for (let y=50;y<330;y+=55) for (let x=25;x<775;x++)
    sample.dot(x,y+Math.round(x*Math.tan(Math.PI/60)));
  assert.ok(Math.abs(correction(sample)+3)<=.25);
});
test("table ruling detection ignores shorter glyphs",()=>{
  const sample=paper();
  for (const x of [40,400,760]) for(let y=40;y<=360;y++) sample.dot(x,y);
  for (const y of [40,200,360]) for(let x=40;x<=760;x++) sample.dot(x,y);
  for(let y=100;y<150;y++) sample.dot(80,y);
  assert.deepEqual(grid(sample),{x:[40,400,760],y:[40,200,360]});
});

test("column inference keeps leading empty cells and assigns scanned words",()=>{
  const parts=words(["5\t1\t1\t1\t1\t1\t20\t10\t30\t10\t95\t名前",
    "5\t1\t1\t1\t1\t2\t150\t10\t30\t10\t95\t番号",
    "5\t1\t1\t1\t2\t1\t154\t50\t30\t10\t95\t001"].join("\n"));
  const expected=[["名前","番号"],["","001"]];
  assert.deepEqual(table(parts),expected);
  assert.deepEqual(table(parts,{x:[0,100,200],y:[0,30,80]}),expected);
});

test("XLSX uses inline strings, escapes XML and never creates formulas",async()=>{
  assert.equal(column(26),"AA");
  const zip=workbook(new JSZip(),[["=SUM(1,2)","001","<&>"]]);
  const xml=await zip.file("xl/worksheets/sheet1.xml").async("string");
  assert.match(xml,/&lt;&amp;&gt;/);
  assert.doesNotMatch(xml,/<f>/);
  assert.equal(xml.match(/inlineStr/g).length,3);
});
