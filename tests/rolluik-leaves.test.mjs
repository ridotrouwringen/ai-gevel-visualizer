import test from 'node:test';
import assert from 'node:assert/strict';
import {crossingLeaves} from '../.test-build/lib/foreground-cache.js';
test('crossing leaf survives but isolated green reflection stays covered',()=>{
 const rgb=Buffer.alloc(100*100*3,160),coverage=Buffer.alloc(10000);
 for(let y=0;y<100;y++)for(let x=0;x<100;x++){
   const i=y*100+x;
   if(x>=30&&x<80)coverage[i]=255;
   if(y>30&&y<50&&((x>15&&x<43)||(x>55&&x<70)))rgb.set([22,49,10],i*3);
 }
 const mask=crossingLeaves(rgb,coverage,100,100);
 assert.equal(mask[4036],255);
 assert.equal(mask[4060],0);
 assert.equal(mask[4050],0);
});
