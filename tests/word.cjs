"use strict";
const assert=require("node:assert/strict");
const JSZip=require("jszip");
const {PDFDocument}=require("pdf-lib");

module.exports=async function checkWordLayout(page) {
  const ns='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:a="urn:a" xmlns:r="urn:r"';
  const file=page.locator("#file");
  async function open(body,styles="",more={}) {
    const zip=new JSZip();
    zip.file("word/document.xml",'<w:document '+ns+'><w:body>'+body+'</w:body></w:document>');
    if (styles) zip.file("word/styles.xml",'<w:styles '+ns+'>'+styles+'</w:styles>');
    for(const [path,content] of Object.entries(more)) zip.file("word/"+path,content);
    const buffer=await zip.generateAsync({type:"nodebuffer",compression:"DEFLATE"});
    await file.setInputFiles({name:"校務.docx",mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",buffer});
    await page.locator("#choose:enabled").waitFor();
  }
  const para='<w:p><w:pPr><w:pStyle w:val="child"/></w:pPr><w:r><w:rPr><w:color w:val="112233"/></w:rPr><w:t>春、夏「秋」冬</w:t></w:r></w:p>';
  const styles='<w:style w:styleId="base"><w:pPr><w:spacing w:before="200"/><w:ind w:left="240"/></w:pPr><w:rPr><w:b/><w:color w:val="FF0000"/></w:rPr></w:style>'+
    '<w:style w:styleId="child"><w:basedOn w:val="base"/><w:rPr><w:sz w:val="28"/></w:rPr></w:style>';
  const row='<w:tr><w:tc><w:p><w:r><w:t>左</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>右</w:t></w:r></w:p></w:tc></w:tr>';
  const table='<w:tbl><w:tblGrid><w:gridCol w:w="1000"/><w:gridCol w:w="3000"/></w:tblGrid>'+row+'</w:tbl>';
  // Record only these synthetic glyphs at the actual canvas drawing boundary.
  await page.evaluate(()=>{
    const proto=CanvasRenderingContext2D.prototype;
    const {fillText,strokeRect}=proto;
    const draws={glyphs:[],widths:[]};
    window.testDraws=draws;
    window.undoTestDraws=()=>{Object.assign(proto,{fillText,strokeRect});delete window.testDraws;delete window.undoTestDraws;};
    proto.fillText=function(text,x,y){draws.glyphs.push({text,x,y,font:this.font,color:this.fillStyle});return fillText.apply(this,arguments);};
    proto.strokeRect=function(x,y,w){draws.widths.push(w);return strokeRect.apply(this,arguments);};
  });
  await open(para+table+'<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>終</w:t><w:drawing><a:blip r:embed="remote"/></w:drawing></w:r></w:p><w:sectPr><w:headerReference/></w:sectPr>',styles,
    {"_rels/document.xml.rels":'<Relationships><Relationship Id="remote" TargetMode="External" Target="https://example.invalid/not-allowed"/></Relationships>'});
  assert.ok(await page.locator("#result").isVisible(),await page.locator("#status").innerText());
  const record=await page.evaluate(()=>{const value=window.testDraws;window.undoTestDraws();return value;});
  assert.equal(record.glyphs.map(g=>g.text).join(""),"春、夏「秋」冬左右終");
  assert.equal(record.glyphs[0].x,64);
  assert.equal(record.glyphs[0].y,62);
  assert.match(record.glyphs[0].font,/14px/);
  assert.equal(record.glyphs[0].color,"#112233");
  assert.ok(Math.abs(record.widths[1]-3*record.widths[0])<.01);
  assert.match(await page.locator("#warnings").innerText(),/ヘッダー.*外部参照/);
  const [saved]=await Promise.all([page.waitForEvent("download"),page.locator("#download").click()]);
  const data=await require("node:fs/promises").readFile(await saved.path());
  assert.equal((await PDFDocument.load(data)).getPageCount(),2);

  async function reject(body,styles,reason) {
    await open(body,styles);
    assert.match(await page.locator("#status").innerText(),reason);
    assert.ok(await page.locator("#result").isHidden());
    assert.equal(await page.locator("#download").getAttribute("href"),null);
  }
  await reject('<w:tbl><w:tr><w:tc>'+para+'</w:tc></w:tr></w:tbl>',styles.replace("<w:b/>","<w:vanish/>"),/非表示/);
  await reject(para,styles.replace("<w:pPr>",'<w:basedOn w:val="child"/><w:pPr>'),/循環/);
  await reject('<w:ins>'+para+'</w:ins>',styles,/変更履歴/);
  await reject(table.replace("<w:tc>",'<w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>'),"",/結合セル/);
  await reject(para+'<w:sdt><w:t>漏れ</w:t></w:sdt>',styles,/本文の一部/);
  const media={
    "_rels/document.xml.rels":'<Relationships><Relationship Id="i" Target="media/p.png"/></Relationships>',
    "media/p.png":await require("node:fs/promises").readFile(require("node:path").join(__dirname,"../assets/icon-192.png"))
  };
  const img='<a:blip r:embed="i"/>';
  const drawing=xml=>'<w:p><w:r><w:drawing>'+xml+'</w:drawing></w:r></w:p>';
  await open(para+drawing(img+'<a:srcRect r="0"/><a:prstGeom prst="rect"/>'),styles,media);
  assert.ok(await page.locator("#result").isVisible());
  for (const xml of [img+'<a:srcRect r="50000"/>',img+'<a:fillRect l="-5%"/>',
    '<a:docPr hidden="1"/>'+img,img+img,img+'<a:prstGeom prst="ellipse"/>',
    '<a:blip r:embed="i"><a:alphaModFix amt="0"/></a:blip>',img+'<a:custGeom/>',
    '<a:anchor>'+img+'</a:anchor>','<a:blip r:embed="i" r:link="remote"/>']) {
    await open(para+drawing(xml),styles,media);
    assert.match(await page.locator("#status").innerText(),/画像は変換できません/);
    assert.ok(await page.locator("#result").isHidden());
    assert.equal(await page.locator("#download").getAttribute("href"),null);
  }
  await reject(para+'<w:tbl><w:tr><w:tc><w:sdt><w:sdtContent>'+drawing(img)+
    '</w:sdtContent></w:sdt></w:tc></w:tr></w:tbl>',styles,/本文の一部/);
  await reject(table.replace("<w:tr>","<w:tr><w:trPr><w:hidden/></w:trPr>"),"",/非表示/);
  await reject(para+" ".repeat(8*1024**2),styles,/展開後/);
};
