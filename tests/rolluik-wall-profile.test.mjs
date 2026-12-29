import test from 'node:test';
import assert from 'node:assert/strict';
import {wallRelief,rolluikComponentGeometry} from '../.test-build/lib/rolluik-components.js';
// Approximate aperture positions read from the portrait composite, not survey data.
const windows=[[[516,918],[717,962],[723,1462],[521,1442]],[[762,975],[933,1016],[951,1487],[772,1462]]].map(q=>q.map(([x,y])=>({x,y})));
const hints={courseUnit:1/39,scaleSource:'masonry-count-60mm-assumption'};
test('portrait facade shares relief across both openings and joins bevel to end plate',()=>{
 const d=wallRelief(windows[0],windows,1153,2048);
 assert.ok(d&&d.x>0&&d.y<0);
 for(const q of windows){
   assert.deepEqual(wallRelief(q,[...windows].reverse(),1153,2048),d);
   const g=rolluikComponentGeometry(q,'OP_DE_DAG',1153,2048,hints,undefined,undefined,d);
   const face=n=>g.faces.find(f=>f.name===n);
   const cap=face('cassette-front'),bevel=face('cassette-bevel');
   assert.deepEqual(cap.visibleQuad.slice(2).reverse(),bevel.quad.slice(0,2));
   const side=g.faces.find(f=>f.cut);
   assert.deepEqual(side.cut.slice(0,2),[bevel.quad[0],bevel.quad[3]]);
   assert.ok(face('left-guide').quad[0].x>face('left-guide-wall-foot').quad[0].x);
   assert.deepEqual(face('curtain').quad[0],q[0]);
 }
 assert.equal(wallRelief(windows[0],[windows[1].map((p,i)=>({...p,y:p.y+(i===1||i===2?-125:0)}))],1153,2048),null);
});

import {alignWallHeads} from '../.test-build/lib/rolluik-components.js';
test('wall courses align uneven heads without moving sills or bridging different floors',()=>{
 const gray=Buffer.alloc(1153*2048);
 for(let y=600;y<1100;y++)for(let x=500;x<990;x++)gray[y*1153+x]=Math.floor(y-.275*x)%13<2?210:110;
 const pair=[[[530,913],[714,969],[721,1470],[527,1447]],[[775,985],[937,1026],[964,1502],[785,1476]]].map(q=>q.map(([x,y])=>({x,y})));
 const make=(offset=0)=>pair.map((quad,i)=>{
   const q=quad.map(p=>({...p,y:p.y+i*offset}));
   return {q,g:rolluikComponentGeometry(q,'OP_DE_DAG',1153,2048,hints,undefined,undefined,wallRelief(q,pair,1153,2048))};
 });
 const rows=make(),before=structuredClone(rows);
 alignWallHeads(rows,Buffer.alloc(gray.length),1153,2048);
 assert.deepEqual(rows,before);
 alignWallHeads(rows,gray,1153,2048);
 const [a,b,c,d]=rows.flatMap(r=>r.g.faces.find(f=>f.name==='cassette-front').quad.slice(0,2));
 for(const p of [c,d])assert.ok(Math.abs(p.y-a.y-(p.x-a.x)*(b.y-a.y)/(b.x-a.x))<1e-6);
 for(const [i,r] of rows.entries()){
   assert.deepEqual(r.q,before[i].q);
   assert.deepEqual(r.g.faces.find(f=>f.name==='bottom').quad.slice(2),before[i].g.faces.find(f=>f.name==='bottom').quad.slice(2));
 }
 const different=make(90),saved=structuredClone(different);
 alignWallHeads(different,gray,1153,2048);
 assert.deepEqual(different,saved);
});
