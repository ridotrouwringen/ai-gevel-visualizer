import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {renderRolluikComponents,rolluikComponentGeometry} from '../.test-build/lib/rolluik-components.js';
import {colourRolluikRgb} from '../.test-build/lib/rolluik-colour.js';

test('a 42-course curtain has no extra dark seal between slats in any colour',async()=>{
 const raw=await sharp('public/products/rolluik.png').extract({left:28,top:46,width:1264,height:1090}).ensureAlpha().raw().toBuffer();
 const alpha=Buffer.alloc(1264*1090),rgb=Buffer.alloc(alpha.length*3);
 for(let i=0;i<alpha.length;i++){
   alpha[i]=raw[i*4+3];
   for(let c=0;c<3;c++)rgb[3*i+c]=raw[4*i+c];
 }
 const q=[{x:50,y:100},{x:350,y:100},{x:350,y:1360},{x:50,y:1360}];
 const g=rolluikComponentGeometry(q,'OP_DE_DAG',400,1400,{scaleSource:'masonry-count-60mm-assumption',courseUnit:1/42});
 for(const colour of ['RAL_9010','RAL_9001','RAL_7016','RAL_9005']){
   const r=renderRolluikComponents(colourRolluikRgb(rgb,alpha,1264,1090,colour),alpha,g,400,1400,{filterRgb:true});
   const profile=Array.from({length:1100},(_,y)=>{
     let sum=0;
     for(let x=90;x<310;x++)sum+=r.rgb[((y+200-r.top)*r.width+x-r.left)*3+1];
     return sum/220;
   });
   const first=Math.min(...profile.slice(0,320));
   const rest=Math.min(...profile.slice(320));
   assert.ok(rest>=first-12,colour+' dark seam: '+rest+' vs '+first);
 }
});
