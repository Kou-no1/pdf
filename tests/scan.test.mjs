import test from "node:test";
import assert from "node:assert/strict";
import {correction} from "../docx/deskew.mjs";
import {margins,full,rotation,tonePixels} from "../scan/core.mjs";
import {cropBounds} from "../image/core.mjs";

function sample(paper,kind) {
  const width=600,height=800;
  const data=new Uint8ClampedArray(width*height*4);
  function dot(x,y,color) {
    const p=(y*width+x)*4;
    data[p]=data[p+1]=data[p+2]=color;
    data[p+3]=255;
  }
  let seed=35;
  function random(max) {
    seed=Math.imul(1664525,seed)+1013904223>>>0;
    return seed%max;
  }
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) dot(x,y,paper+random(29)-14);
  if(kind==="corners")for(const x of [2,597]) for(const y of [2,797]) dot(x,y,0);
  if(kind!=="blank") for(let y=65;y<=750;y+=40) for(let x=50;x<550;x++) {
    const angle=typeof kind==="number"?kind:0;
    const t=y+Math.round((x-300)*Math.tan(angle*Math.PI/180));
    dot(x,t,kind==="faint"?210:0);
  }
  if(kind==="photo")for(let y=120;y<=600;y++)for(let x=80;x<=520;x++)dot(x,y,random(254));
  return {width,height,data};
}
for (const paper of [238,245]) test("A17–18 R4 noisy scan6, paper "+paper,()=>{
  for(const angle of [-3,3]) {
    const im=sample(paper,angle);
    assert.ok(Math.abs(correction(im)+angle)<=.25);
    const proposed=margins(im,9);
    assert.ok(!proposed.hold && proposed.box.left>5 && proposed.box.right<95);
    assert.deepEqual(cropBounds(im.data,600,800,0),{x:0,y:0,w:600,h:800});
  }
  const blank=sample(paper,"blank");
  assert.equal(correction(blank),0);
  assert.deepEqual(margins(blank,9).box,full());
  const faint=sample(paper,"faint");
  assert.ok(margins(faint,9).box.left>5);
  const corner=margins(sample(paper,"corners"),9);
  assert.ok(corner.hold && corner.outside);
  const photo=margins(sample(paper,"photo"),9);
  assert.ok(photo.box.top>0 && photo.box.bottom<100);
});
test("A18 small crop held; color reset uses original",()=>{
  const im=sample(245,"blank");
  im.data.fill(0,600*400*4,600*401*4);
  const result=margins(im,10);
  assert.ok(result.hold && result.small);
  const pixel=Uint8Array.of(210,210,210,255),src=pixel.slice();
  tonePixels(pixel,{tone:"bw",threshold:160});
  assert.equal(pixel[0],255);
  tonePixels(src,{tone:"color"});
  assert.equal(src[0],210);
});
test("A19 rotation bounded before allocation",()=>{
  for(const [w,h] of [[3600,1666],[1666,3600],[3000,2000],[2000,3000]]) {
    for (const a of [-5,0,5]) {
      const {width,height}=rotation(w,h,a);
      assert.ok(width*height<=6000000 && width<=3600 && height<=3600);
    }
  }
});

import {lightenPaper} from "../scan/core.mjs";
test("B10 shadow lightening is optional and preserves black text",()=>{
  const image=sample(238,"faint");
  for(let y=0;y<image.height;y++) for(let x=0;x<300;x++) {
    const p=4*(y*image.width+x);
    for(let c=0;c<3;c++) image.data[p+c]=x===100?0:170;
  }
  const original=image.data.slice();
  lightenPaper(image,0);
  assert.deepEqual(image.data,original);
  lightenPaper(image,100);
  assert.ok(image.data[4*50]>235);
  assert.equal(image.data[4*100],0);
  assert.equal(image.data[4*100+3],255);
});
