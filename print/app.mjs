import {$,choice,say,check,render,encode,setup,formatSize} from "../tools/io.mjs";
import {counts,sheet,slot,placement} from "./core.mjs";

let total;
function plan() {
  const count = counts[choice("layout")];
  $("start").disabled = !$("numbers").checked;
  $("plan").textContent = "原稿 "+total+"ページ → 用紙 "+Math.ceil(total/count)+"枚（片面）";
}
const {run} = setup("print", pdf => { total=pdf.numPages; plan(); });
$("work").addEventListener("input",plan);

$("make").onclick = () => run(async ({file,pdf,signal,finish}) => {
  const layout=choice("layout"), quality=choice("quality"), count=counts[layout];
  const numbered=$("numbers").checked, first=$("start").valueAsNumber;
  check(!numbered || $("start").checkValidity() && Number.isInteger(first),"開始番号は1〜9999の整数で指定してください。");
  const {PDFDocument,StandardFonts,degrees} = window.PDFLib;
  const out=await PDFDocument.create();
  const source=quality==="none" ? await PDFDocument.load(await file.arrayBuffer()) : null;
  const font=numbered && await out.embedFont(StandardFonts.Helvetica);
  let target, bytes=0;
  for (let i=0;i<total;i++) {
    signal.throwIfAborted();
    say("作成中 "+(i+1)+" / "+total);
    const page=await pdf.getPage(i+1);
    const {width:w,height:h,rotation}=page.getViewport({scale:1});
    const [W,H]=sheet(layout,w,h);
    if (i%count===0) {
      target=out.addPage([W,H]);
      if (numbered) {
        const text=String(first+Math.floor(i/count)), size=Math.min(11,H*.09,W*.09);
        target.drawText(text,{x:(W-font.widthOfTextAtSize(text,size))/2,y:Math.min(8,H*.05),font,size});
      }
    }
    const box=slot(layout,i%count,W,H,w,h,numbered);
    if (source) {
      const original=source.getPage(i);
      if (original.node.Contents()) {
        const [left,bottom,right,top]=page.view;
        const embedded=await out.embedPage(original,{left,bottom,right,top});
        target.drawPage(embedded,{...placement(box,rotation),rotate:degrees(-rotation)});
      }
    } else {
      const small=quality==="small";
      const {canvas}=await render(page,(small?96:150)*Math.min(1,box.width/w));
      const data=await encode(canvas,"image/jpeg",small ? .55 : .8);
      canvas.width=canvas.height=0;
      bytes+=data.length;
      check(bytes<=100*1024**2,"圧縮後の画像が100 MiBを超えました。ページを分割してください。");
      target.drawImage(await out.embedJpg(data),box);
    }
    page.cleanup();
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  const data=await out.save();
  signal.throwIfAborted();
  const rate=Math.round((1-data.length/file.size)*100);
  finish(data,"印刷.pdf",out.getPageCount()+"枚 ・ "+formatSize(file.size)+" → "+formatSize(data.length)+
    (data.length>file.size ? "（元より大きくなりました）" : "（約"+rate+"%削減）"));
});
