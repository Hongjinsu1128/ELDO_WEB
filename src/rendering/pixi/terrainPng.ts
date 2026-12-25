import { Texture } from "pixi.js";
import type { TerrainType } from "../../core/worldGen";

const colors: Record<TerrainType, string> = {
  grassland:"#879b55", forest:"#71894b", highland:"#91a05e", mountain:"#777d67",
  snowfield:"#d3d8ca", tundra:"#aebbb1", snow_mountain:"#b6c1b9",
  desert:"#c6a568", desert_mountain:"#a58c65", volcanic:"#67574d",
  jungle:"#5d8245", coast:"#a9a36a", ocean:"#527f92", shallow_water:"#6d9c9d",
  rocky_shore:"#8b9280", river:"#879b55", wasteland:"#887e64",
};
const W=144,H=84;
const points=[[72,0],[144,42],[72,84],[0,42]] as const;
function random(seed:number){return()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};}
function diamond(c:CanvasRenderingContext2D){c.beginPath();c.moveTo(72,0);c.lineTo(144,42);c.lineTo(72,84);c.lineTo(0,42);c.closePath();}
function shade(hex:string,n:number){const v=parseInt(hex.slice(1),16);return `rgb(${Math.max(0,Math.min(255,(v>>16)+n))},${Math.max(0,Math.min(255,((v>>8)&255)+n))},${Math.max(0,Math.min(255,(v&255)+n))})`;}
function tree(c:CanvasRenderingContext2D,x:number,y:number,r:number,broad:boolean){
 c.fillStyle="#263d27";c.beginPath();c.ellipse(x+2,y+2,r*1.1,r*.48,0,0,Math.PI*2);c.fill();
 c.fillStyle="#594d30";c.fillRect(x-1,y,2,r*.75);
 for(let k=0;k<3;k++){c.fillStyle=["#304e2c","#416337","#5d7842"][k];c.beginPath();if(broad)c.arc(x,y-r*.25,r*(1-k*.12),0,Math.PI*2);else{c.moveTo(x,y-r*(1.4-k*.25));c.lineTo(x-r*(1-k*.2),y+r*.35);c.lineTo(x+r*(1-k*.2),y+r*.35);c.closePath();}c.fill();}
}
function hill(c:CanvasRenderingContext2D,x:number,y:number,r:number,rock:boolean,snow:boolean){
 c.fillStyle="rgba(30,43,25,.35)";c.beginPath();c.ellipse(x+3,y+r*.55,r*1.3,r*.55,0,0,Math.PI*2);c.fill();
 c.beginPath();c.moveTo(x-r,y+r*.4);c.lineTo(x-r*.3,y-r*.65);c.lineTo(x+r*.12,y-r);c.lineTo(x+r,y+r*.4);c.closePath();c.fillStyle=rock?"#6d7564":"#687c40";c.fill();
 c.beginPath();c.moveTo(x+r*.12,y-r);c.lineTo(x+r,y+r*.4);c.lineTo(x+r*.15,y+r*.15);c.closePath();c.fillStyle=rock?"#4d5c52":"#526b36";c.fill();
 if(snow){c.beginPath();c.moveTo(x-r*.3,y-r*.65);c.lineTo(x+r*.12,y-r);c.lineTo(x+r*.5,y-r*.3);c.lineTo(x+r*.15,y-r*.4);c.lineTo(x,y-r*.2);c.closePath();c.fillStyle="#e4e5d6";c.fill();}
}
function water(c:CanvasRenderingContext2D,mask:number){
 const ends=[[108,21],[108,63],[36,63],[36,21]];
 c.lineCap="round";c.lineJoin="round";
 for(let i=0;i<4;i++)if(mask&(1<<i)){const [x,y]=ends[i];c.beginPath();c.moveTo(72,42);c.quadraticCurveTo(72+(x-72)*.35,42+(y-42)*.9,x,y);c.strokeStyle="#c2b77a";c.lineWidth=17;c.stroke();c.strokeStyle="#477e8e";c.lineWidth=13;c.stroke();c.strokeStyle="#78b5b6";c.lineWidth=7;c.stroke();c.strokeStyle="rgba(224,237,204,.6)";c.lineWidth=1.3;c.stroke();}
}
export async function createTerrainPngTextures():Promise<{base:Record<TerrainType,Texture>; rivers:Texture[]}>{
 const base={} as Record<TerrainType,Texture>;
 const render=async(type:TerrainType,mask=0)=>{
  const canvas=document.createElement("canvas");canvas.width=W;canvas.height=H;
  const c=canvas.getContext("2d")!;const rand=random(741+Object.keys(colors).indexOf(type)*97+mask*19);
  c.save();diamond(c);c.clip();c.fillStyle=colors[type];c.fillRect(0,0,W,H);
  for(let i=0;i<11000;i++){const x=rand()*W,y=rand()*H,n=(rand()-.5)*42;c.fillStyle=shade(colors[type],n);c.globalAlpha=.24;c.fillRect(x,y,1+rand()*2,1);}
  c.globalAlpha=1;
  if(type==="forest"||type==="jungle"){for(let i=0;i<29;i++){const x=20+rand()*104,y=17+rand()*50;tree(c,x,y,4+rand()*5,type==="jungle");}}
  if(["highland","mountain","snow_mountain","desert_mountain","rocky_shore"].includes(type)){for(let i=0;i<(type==="highland"?4:6);i++){hill(c,24+i*18,40+rand()*15,9+rand()*12,type!=="highland",type==="snow_mountain");}}
  if(type==="grassland"||type==="coast"){for(let i=0;i<5;i++){const x=18+rand()*108,y=18+rand()*45;c.fillStyle="#536b39";c.beginPath();c.arc(x,y,1+rand()*2,0,Math.PI*2);c.fill();}}
  if(["ocean","shallow_water","tundra"].includes(type)){for(let i=0;i<12;i++){const x=rand()*130,y=rand()*75;c.strokeStyle="rgba(224,236,213,.45)";c.lineWidth=.8;c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+6,y-2,x+12,y);c.stroke();}}
  if(type==="volcanic"){hill(c,72,43,22,true,false);c.fillStyle="#c86a36";c.beginPath();c.ellipse(72,27,6,2.5,0,0,Math.PI*2);c.fill();}
  if(type==="river")water(c,mask||15);
  c.restore();diamond(c);c.strokeStyle="rgba(40,52,30,.25)";c.lineWidth=1;c.stroke();
  const image=new Image();image.src=canvas.toDataURL("image/png");await image.decode();return Texture.from(image);
 };
 for(const type of Object.keys(colors) as TerrainType[])base[type]=await render(type);
 const rivers=await Promise.all(Array.from({length:16},(_,mask)=>render("river",mask)));
 return {base,rivers};
}
