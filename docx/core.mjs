// Only plain text and locally rendered JPEGs enter the DOCX package.
const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const drawing = "http://schemas.openxmlformats.org/drawingml/2006";
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const relations = body => xml + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + body + '</Relationships>';

export function lines(items) {
  const result = [];
  let line = "", last;
  function flush() {
    if (line.trim()) result.push(line);
    line = "";
    last = null;
  }
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    const [, , , , x, y] = item.transform;
    if (last && Math.abs(y - last.y) > Math.max(2, item.height * .55)) flush();
    if (last && x - last.end > item.height * .25 && !/\s$/.test(line) && !/^\s/.test(item.str)) line += " ";
    line += item.str;
    last = {end:x + item.width, y};
    if (item.hasEOL) flush();
  }
  flush();
  return result;
}

function escapeText(text) {
  return text.toWellFormed().replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/gu, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function picture(id, width, height) {
  // Fit within the A4 text area, leaving space for the paragraph mark.
  const scale = Math.min(6450000 / width, 9400000 / height);
  const size = 'cx="' + Math.round(width * scale) + '" cy="' + Math.round(height * scale) + '"';
  return '<w:drawing><wp:inline><wp:extent ' + size + '/><wp:docPr id="' + id + '" name="Page ' + id + '"/>' +
    '<a:graphic><a:graphicData uri="' + drawing + '/picture"><pic:pic>' +
    '<pic:nvPicPr><pic:cNvPr id="' + id + '" name="Page ' + id + '"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="rId' + id + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ' + size + '/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
    '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>';
}

export function build(zip, pages) {
  zip.file("[Content_Types].xml", xml +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="jpg" ContentType="image/jpeg"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file("_rels/.rels", relations('<Relationship Id="rId1" Type="' + office + '/officeDocument" Target="word/document.xml"/>'));
  const body = [], links = [];
  pages.forEach((page, index) => {
    const id = index + 1;
    function paragraph(content, first) {
      body.push('<w:p><w:pPr>', index && first ? '<w:pageBreakBefore/>' : "",
        '<w:spacing w:before="0" w:after="0"/>', page.jpeg ? '<w:jc w:val="center"/>' : "",
        '</w:pPr><w:r>', content, '</w:r></w:p>');
    }
    if (page.jpeg) {
      const path = "media/page" + id + ".jpg";
      zip.file("word/" + path, page.jpeg);
      links.push('<Relationship Id="rId' + id + '" Type="' + office + '/image" Target="' + path + '"/>');
      paragraph(picture(id, page.width, page.height), true);
    } else {
      page.lines.forEach((line, i) => paragraph('<w:t xml:space="preserve">' + escapeText(line) + '</w:t>', i === 0));
    }
  });
  zip.file("word/_rels/document.xml.rels", relations(links.join("")));
  zip.file("word/document.xml", xml +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="' + office +
    '" xmlns:wp="' + drawing + '/wordprocessingDrawing" xmlns:a="' + drawing + '/main" xmlns:pic="' + drawing + '/picture">' +
    '<w:body>' + body.join("") + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="800" w:right="800" w:bottom="800" w:left="800" w:header="400" w:footer="400" w:gutter="0"/>' +
    '</w:sectPr></w:body></w:document>');
  return zip;
}
