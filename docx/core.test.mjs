import {normalizeJapanese} from "./ocr.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {build,lines} from "./core.mjs";

test("combine Japanese fragments and detect line endings", () => {
  const item = (str,x,y,hasEOL=false) => ({str, transform:[10,0,0,10,x,y],width:10,height:10,hasEOL});
  assert.deepEqual(lines([item("国",0,40),item("語",10,40),item("A",30,40,true),
    item("本文",0,40),item("次",0,20)]),["国語 A","本文","次"]);
  assert.deepEqual(lines([item(" ",0,1)]),[]);
});

test("plain text cannot inject XML or external relationships", () => {
  const zip = build(new MapZip(),[{lines:["教材 & <w:br/>\x01😀"]}]);
  assert.match(zip.get("word/document.xml"),/教材 &amp; &lt;w:br\/&gt;😀/);
  assert.doesNotMatch(zip.get("word/_rels/document.xml.rels"),/Target=/);
});

test("mixed documents reference distinct embedded pictures and page breaks", () => {
  const image = {width:300,height:150,jpeg:new Uint8Array([255,216])};
  const zip = build(new MapZip(),[image,{lines:["授業"]},image]);
  assert.equal(zip.get("word/document.xml").match(/pageBreakBefore/g).length,2);
  for (const i of [1,3]) {
    assert.ok(zip.has("word/media/page"+i+".jpg"));
    assert.ok(zip.get("word/_rels/document.xml.rels").includes('Id="rId'+i+'"'));
  }
});

class MapZip extends Map {
  file(name,data) { this.set(name,data); }
}

test("OCR removes Japanese glyph gaps while preserving lines and English", () => {
  assert.equal(normalizeJapanese("日 本 語 の 学 習 資 料\nNew York　東 京\n"), "日本語の学習資料\nNew York　東京");
  assert.equal(normalizeJapanese(" \n"), "");
});
