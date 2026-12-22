import {cropBounds} from "../image/core.mjs";
import {correction} from "../docx/deskew.mjs";

export const full=()=>({left:0,top:0,right:100,bottom:100});
export const fresh=()=>({angle:0,auto:false,box:full(),manual:false,tone:"color",threshold:160,shadow:0});
const gray=(r,g,b)=>Math.round(.299*r+.587*g+.114*b);
export function tonePixels(data,{tone,threshold}) {
  if (tone==="color") return;
  for (let i=0;i<data.length;i+=4) {
    const v=gray(data[i],data[i+1],data[i+2]);
    data[i]=data[i+1]=data[i+2]=tone==="gray"?v:v<threshold?0:255;
  }
}

// Reduce before allocating any rotated surface, including for pages near both limits.
export function rotation(w,h,angle,side=3600,max=6000000) {
  const radians=angle*Math.PI/180;
  const c=Math.abs(Math.cos(radians)),s=Math.abs(Math.sin(radians));
  const W=w*c+h*s,H=h*c+w*s;
  const scale=Math.min(1,(side-1)/Math.max(W,H),Math.sqrt((max-2*side-1)/(W*H)));
  return {width:Math.ceil(W*scale),height:Math.ceil(H*scale),scale,radians};
}

function percentile(histogram,n) {
  for(let i=0;i<255;i++) if ((n-=histogram[i])<=0) return i;
  return 255;
}

// Estimate paper from the brighter middle of the histogram. Use a local
// support test only on the detection mask. Never erase pixels in the source.
export function margins({width:w,height:h,data},pad) {
  const hist=new Uint32Array(256), luma=new Uint8Array(w*h);
  for (let i=0;i<luma.length;i++) hist[luma[i]=gray(data[4*i],data[4*i+1],data[4*i+2])]++;
  const paper=percentile(hist,w*h*.65);
  const threshold=Math.max(1,paper-Math.max(12,Math.ceil((paper-percentile(hist,w*h*.40))*3.5)));
  const mask=new Uint8Array(data.length);
  let count=0;
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const i=y*w+x;
    if (luma[i]>=threshold) continue;
    let n=0;
    for(let v=Math.max(0,y-2);v<=Math.min(y+2,h-1);v++)
      for(let u=Math.max(0,x-2);u<=Math.min(x+2,w-1);u++) if(luma[v*w+u]<threshold) n++;
    if (n>=5) {mask[i*4+3]=255;count++;}
  }
  const bounds=cropBounds(mask,w,h,pad,threshold);
  const {x,y,w:bw,h:bh}=bounds;
  const down=(v,n)=>Math.floor(1000*v/n)/10,up=(v,n)=>Math.ceil(1000*v/n)/10;
  const box={left:down(x,w),top:down(y,h),right:up(x+bw,w),bottom:up(y+bh,h)};
  let outside=false;
  for (let i=0;i<luma.length;i++) {
    if (luma[i]<Math.min(threshold,paper-25) && (i%w<x || i%w>=x+bw || i/w<y || i/w>=y+bh)) {
      outside=true; break;
    }
  }
  const small=bw*bh<.6*w*h;
  return {paper,threshold,box,small,outside,hold:outside||small,blank:count===0};
}

function blank(target,w,h) {
  target.width=w;
  target.height=h;
  const ctx=target.getContext("2d",{alpha:false,willReadFrequently:true});
  ctx.fillStyle="white";
  ctx.fillRect(0,0,w,h);
  return ctx;
}
export function suggest(source,angle,pointWidth) {
  const w=source.width,h=source.height;
  if(angle==null) angle=correction(source.getContext("2d").getImageData(0,0,w,h));
  const info=rotation(w,h,angle,1000,1000000);
  const temp=document.createElement("canvas");
  const ctx=blank(temp,info.width,info.height);
  ctx.translate(temp.width/2,temp.height/2);
  ctx.rotate(info.radians);
  ctx.scale(info.scale,info.scale);
  ctx.drawImage(source,-w/2,-h/2);
  const proposal=margins(ctx.getImageData(0,0,temp.width,temp.height),Math.ceil(3*72/25.4*w*info.scale/pointWidth));
  temp.width=temp.height=0;
  return {angle,proposal,manual:false,box:proposal.hold?full():proposal.box};
}

// Draw from the original every time. Crop in the deskewed coordinate system,
// then center inside the original paper. No second full-size rotated canvas.
export function paint(source,target,options,frame=false) {
  const {angle,box}=options;
  const w=source.width,h=source.height,info=rotation(w,h,angle);
  const W=info.width,H=info.height;
  const x=box.left*W/100,y=box.top*H/100;
  const cw=(box.right-box.left)*W/100,ch=(box.bottom-box.top)*H/100;
  const ctx=blank(target,frame?W:w,frame?H:h);
  const k=frame?1:Math.min(w/cw,h/ch);
  ctx.save();
  if (!frame) {
    ctx.translate((w-cw*k)/2,(h-ch*k)/2);
    ctx.scale(k,k);
    ctx.beginPath();
    ctx.rect(0,0,cw,ch);
    ctx.clip();
    ctx.translate(-x,-y);
  }
  ctx.translate(W/2,H/2);
  ctx.rotate(info.radians);
  ctx.scale(info.scale,info.scale);
  ctx.drawImage(source,-w/2,-h/2);
  ctx.restore();
  if (frame) {
    ctx.fillStyle="rgba(175,32,6,.27)";
    ctx.beginPath();
    ctx.rect(0,0,W,H);
    ctx.rect(x,y,cw,ch);
    ctx.fill("evenodd");
    ctx.strokeStyle="#00644a";
    ctx.lineWidth=3;
    ctx.strokeRect(x,y,cw,ch);
    for(const [a,b] of [[x,y],[x+cw,y+ch]]) {
      ctx.fillStyle="#00644a";
      ctx.strokeStyle="white";
      ctx.beginPath();ctx.arc(a,b,Math.max(9,W*.025),0,2*Math.PI);ctx.fill();ctx.stroke();
    }
  } else if(options.tone!=="color" || options.shadow) {
    const pixels=ctx.getImageData(0,0,w,h);
    lightenPaper(pixels,options.shadow);
    tonePixels(pixels.data,options);
    ctx.putImageData(pixels,0,0);
  }
}

// Build a coarse luminance image with a high percentile per block so that
// text contributes less than surrounding paper. Smooth it and interpolate
// over the original pixels; never feed a corrected preview back as input.
export function lightenPaper({width:w,height:h,data},strength=0) {
  if (!strength) return;
  const block=Math.max(8,Math.ceil(Math.max(w,h)/32));
  const cols=Math.ceil(w/block),rows=Math.ceil(h/block);
  const hist=new Uint32Array(256),light=new Float32Array(cols*rows);
  const at=(v,n)=>Math.max(0,Math.min(v,n-1));
  for(let y=0;y<h;y+=block) for(let x=0;x<w;x+=block) {
    hist.fill(0);
    const bottom=Math.min(h,y+block),right=Math.min(w,x+block);
    for(let j=y;j<bottom;j++) for(let i=x;i<right;i++) {
      const p=4*(j*w+i);
      hist[gray(data[p],data[p+1],data[p+2])]++;
    }
    light[(y/block)*cols+x/block]=percentile(hist,(right-x)*(bottom-y)*.80);
  }
  const gain=light.map((_,i)=>{
    const x=i%cols,y=Math.floor(i/cols);
    let sum=0;
    for(let v=-1;v<=1;v++) for(let u=-1;u<=1;u++)
      sum+=light[at(y+v,rows)*cols+at(x+u,cols)];
    return 1+strength/100*Math.min(.65,Math.max(0,248/(sum/9)-1));
  });
  for(let y=0;y<h;y++) {
    const v=at((y+.5)/block-.5,rows),j=Math.floor(v),dy=v-j;
    const first=j*cols,second=at(j+1,rows)*cols;
    for(let x=0;x<w;x++) {
      const u=at((x+.5)/block-.5,cols),i=Math.floor(u),dx=u-i,k=at(i+1,cols);
      const f=(gain[first+i]*(1-dx)+gain[first+k]*dx)*(1-dy)+
              (gain[second+i]*(1-dx)+gain[second+k]*dx)*dy;
      const p=4*(y*w+x);
      for(let c=0;c<3;c++)data[p+c]=Math.min(255,Math.round(data[p+c]*f));
    }
  }
}
