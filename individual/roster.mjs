// Reused in the distribution and preflight tools. Error messages contain no cell data.
export class RosterError extends Error {}
const limit = 1024 ** 2;
function decode(input) {
  if (typeof input === "string") {
    if (input.length > limit || new TextEncoder().encode(input).length > limit)
      throw new RosterError("名簿は1 MiB以内で指定してください。");
    return { text:input, encoding:"貼り付け" };
  }
  if (!(input instanceof Uint8Array || input instanceof ArrayBuffer) || input.byteLength > limit)
    throw new RosterError("名簿は1 MiB以内で指定してください。");
  for (const encoding of ["UTF-8", "Shift_JIS"]) {
    try {
      return { text:new TextDecoder(encoding,{fatal:true}).decode(input), encoding };
    } catch { /* Try the next supported encoding only for decode errors. */ }
  }
  throw new RosterError("文字コードを読み取れません。CSV UTF-8で保存し直してください。");
}

function fail(line,message) {
  throw new RosterError(line+"行目： "+message);
}

// A record ends at a newline even inside quotes (multiline cells are unsupported).
function fields(line,n,sep) {
  const result = [];
  let i=0;
  do {
    let value="";
    if (line[i]==='"') {
      ++i;
      for (;;) {
        if (i===line.length) fail(n,"引用符またはセル内の改行を確認してください。");
        const ch=line[i++];
        if (ch==='"') {
          if (line[i]!=='"') break;
          ++i;
        }
        value+=ch;
      }
    } else {
      const start=i;
      while (i<line.length && line[i]!==sep) {
        if (line[i]==='"') fail(n,"引用符を確認してください。");
        if (line[i]==="," || line[i]==="\t") fail(n,"タブとカンマを混在させないでください。");
        ++i;
      }
      value=line.slice(start,i);
    }
    if (i<line.length && line[i]!==sep) fail(n,"引用符の後は区切り文字を指定してください。");
    if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(value)) fail(n,"セル内の改行や制御文字は使えません。");
    result.push(value.trim());
    if (result.length>2) fail(n,"番号と氏名の列だけを指定してください。");
    i++;
  } while (i<=line.length);
  return result;
}

export function parseRoster(input) {
  const {text,encoding}=decode(input);
  const source=text.replace(/^\uFEFF/,"").replace(/\r?\n$/,"");
  const lines=source.split(/\r?\n/,52);
  if (lines.length>51) throw new RosterError("名簿は50人までです。");
  const sep=lines[0].includes("\t")?"\t":",";
  const header=fields(lines[0],1,sep).map(v=>v==="出席番号"?"番号":v);
  if (new Set(header).size!==header.length) fail(1,"見出しの重複があります。");
  const idAt=header.indexOf("番号"), nameAt=header.indexOf("氏名");
  if (idAt<0 || header.some(v=>!["番号","氏名"].includes(v)))
    fail(1,"見出しは「番号」（または「出席番号」）と任意の「氏名」です。");
  if (lines.length<2) throw new RosterError("名簿に1人以上入力してください。");
  const numbers=new Map();
  const rows=lines.slice(1).map((line,index)=>{
    const n=index+2;
    if (!line.trim()) fail(n,"空行を取り除いてください。");
    const values=fields(line,n,sep);
    if (values.length!==header.length) fail(n,"列数が見出しと一致しません。");
    const id=values[idAt].replace(/[０-９]/g,ch=>String.fromCharCode(ch.charCodeAt(0)-0xfee0));
    if (!/^[0-9]{1,8}$/.test(id)) fail(n,"番号は1〜8桁の数字にしてください。");
    if (numbers.has(Number(id))) fail(n,numbers.get(Number(id))+"行目と番号が重複しています。");
    numbers.set(Number(id),n);
    const name=values[nameAt]??"";
    if ([...name].length>60 || /[\u202a-\u202e\u2066-\u2069]/u.test(name))
      fail(n,"氏名は方向制御文字を含めず、60文字以内にしてください。");
    return {id,name};
  });
  return {rows,encoding};
}
