import {normalizeJapanese} from "../docx/ocr.mjs";

// Detect continuous, dark ruling lines, allowing tiny gaps in scans.
export function grid({width,height,data}) {
  function dark(x,y) {
    const i=(y*width+x)*4;
    return data[i]+data[i+1]+data[i+2]<540;
  }
  function rules(vertical) {
    const size=vertical ? width : height;
    const span=vertical ? height : width;
    const groups=[];
    for (let i=0;i<size;i++) {
      let longest=0, start=0, last=-10;
      for (let j=0;j<span;j++) {
        if (!(vertical ? dark(i,j) : dark(j,i))) continue;
        if (j-last>4) start=j;
        last=j;
        longest=Math.max(longest,j-start+1);
      }
      if (longest<Math.max(25,span*(vertical ? .065 : .2))) continue;
      const prev=groups.at(-1);
      if (prev && i-prev.end<=5) { prev.end=i; prev.length=Math.max(prev.length,longest); }
      else groups.push({start:i,end:i,length:longest});
    }
    const threshold=Math.max(...groups.map(g=>g.length))*.65;
    return groups.filter(g=>g.length>=threshold).map(g=>Math.round((g.start+g.end)/2));
  }
  const xs=rules(true), ys=rules(false);
  if (xs.length<2 || ys.length<2 || xs.length>150 || ys.length>600) return null;
  // Ignore underlines, dividers and borders that do not intersect the grid.
  const x=xs.filter(i=>ys.filter(j=>dark(i,j)).length>=ys.length*.55);
  const y=ys.filter(j=>x.filter(i=>dark(i,j)).length>=x.length*.55);
  if (x.length<2 || y.length<2 || x.length*y.length<6) return null;
  return {x,y};
}

export function words(tsv) {
  const result=[];
  for (const row of tsv.split("\n")) {
    const values=row.split("\t");
    if (values[0]!=="5" || !values[11]?.trim()) continue;
    const [x,y,w,h]=values.slice(6,10).map(Number);
    result.push({x,y:y+h/2,w,h,text:values[11]});
  }
  return result;
}

function together(parts) {
  return normalizeJapanese(parts.map(p=>p.text).join(" "));
}

export function table(parts, rules) {
  const sorted=parts.filter(p=>p.text.trim()).sort((a,b)=>a.y-b.y || a.x-b.x);
  if (rules) {
    const {x,y}=rules;
    const rows=Array.from({length:y.length-1},()=>Array.from({length:x.length-1},()=>[]));
    for (const p of sorted) {
      const i=y.findIndex(v=>v>p.y)-1, j=x.findIndex(v=>v>p.x+p.w/2)-1;
      rows[i]?.[j]?.push(p);
    }
    return rows.map(row=>row.map(together));
  }
  const groups=[];
  for (const p of sorted) {
    let row=groups.at(-1);
    if (!row || p.y-row[0].y>Math.max(3,row[0].h*.55)) {
      row=[];
      groups.push(row);
    }
    row.push(p);
  }
  const cells=groups.map(row=>{
    const line=[];
    for (const p of row.sort((a,b)=>a.x-b.x)) {
      const last=line.at(-1)?.at(-1);
      if (last && p.x-last.x-last.w<p.h*.85) line.at(-1).push(p);
      else line.push([p]);
    }
    return line;
  });
  // Anchor columns to the fullest row so missing values don't shift later cells.
  const anchors=cells.reduce((longest,row)=>row.length>longest.length?row:longest,[]).map(cell=>cell[0].x);
  if (anchors.length>40 || cells.length>500) throw new RangeError();
  return cells.map(row=>{
    const result=anchors.map(()=>"");
    let col=0;
    for (let i=0;i<row.length;i++) {
      const x=row[i][0].x;
      while (col<anchors.length-(row.length-i) && x>(anchors[col]+anchors[col+1])/2) col++;
      result[col++]=together(row[i]);
    }
    return result;
  });
}

export function column(i) {
  let name="";
  for (let n=i+1;n>0;n=Math.floor((n-1)/26)) name=String.fromCharCode(65+(n-1)%26)+name;
  return name;
}

function escape(text) {
  return text.toWellFormed().replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/gu,"")
    .replace(/_x([a-f0-9]{4})_/gi,"_x005F_x$1_")
    .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
}

// Inline strings preserve leading zeroes and never execute a cell as a formula.
export function workbook(zip,rows) {
  const ns="http://schemas.openxmlformats.org/";
  const rel=ns+"officeDocument/2006/relationships";
  const sheet=ns+"spreadsheetml/2006/main";
  const type="application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const link=(kind,path)=>'<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+kind+'" Target="'+path+'"/></Relationships>';
  zip.file("[Content_Types].xml",'<Types xmlns="'+ns+'package/2006/content-types">'+
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
    '<Override PartName="/xl/workbook.xml" ContentType="'+type+'sheet.main+xml"/>'+
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+type+'worksheet+xml"/></Types>');
  zip.file("_rels/.rels",link("officeDocument","xl/workbook.xml"));
  zip.file("xl/workbook.xml",'<workbook xmlns="'+sheet+'" xmlns:r="'+rel+'"><sheets><sheet name="読み取り結果" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file("xl/_rels/workbook.xml.rels",link("worksheet","worksheets/sheet1.xml"));
  const data=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((text,j)=>
    '<c r="'+column(j)+(i+1)+'" t="inlineStr"><is><t xml:space="preserve">'+escape(text)+'</t></is></c>'
  ).join("")+'</row>').join("");
  zip.file("xl/worksheets/sheet1.xml",'<worksheet xmlns="'+sheet+'"><cols><col min="1" max="'+rows[0].length+
    '" width="22" customWidth="1"/></cols><sheetData>'+data+'</sheetData></worksheet>');
  return zip;
}
