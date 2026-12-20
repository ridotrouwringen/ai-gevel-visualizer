import test from 'node:test';
import assert from 'node:assert/strict';
import {rolluikComponentGeometry,renderRolluikComponents} from '../.test-build/lib/rolluik-components.js';
import {unitQuadHomography,projectHomography} from '../.test-build/lib/perspective-warp.js';

const iw=3200,ih=1802;
const quad=(coords)=>coords.map(([x,y])=>({x:x*iw/2048,y:y*ih/1153}));
const first=quad([[993,621],[1041,636],[1040,737],[990,725]]);
const second=quad([[1066,643],[1110,657],[1110,749],[1066,737]]);
const bigger=quad([[674,534],[748,558],[743,668],[665,652]]);
const hints={scaleSource:'unknown',courseUnit:null,patches:[]};
const mount='OP_DE_DAG', ref={quad:bigger,hints,mountingMode:mount};
const vec=(a,b)=>({x:a.x-b.x,y:a.y-b.y});
const size=({x,y})=>Math.hypot(x,y);
const face=(g,name)=>g.faces.find(f=>f.name===name);
const close=(p,q)=>assert.ok(size(vec(p,q))<1e-7);
function wallFrame(q,g){
 const hom=unitQuadHomography(q), W=g.frameWidthBasis,H=g.frameHeightBasis;
 return (x,y)=>projectHomography(hom,{x:x/W,y:y/H});
}

test('outside shutter on adjacent unmeasured windows has restrained, matching wall relief',()=>{
 const directions=[];
 for(const q of [first,second]){
  const g=rolluikComponentGeometry(q,mount,iw,ih,hints,ref), standalone=rolluikComponentGeometry(q,mount,iw,ih,hints);
  assert.deepEqual(g.faces,standalone.faces,'an earlier large selection must not inflate or displace these shutters');
  assert.equal(g.metricStatus,'indicative');
  assert.equal(g.dimensions.cassetteHeight,180);assert.equal(g.dimensions.cassetteDepth,180);assert.equal(g.dimensions.guideDepth,25);
  const W=g.frameWidthBasis,H=g.frameHeightBasis, wall=wallFrame(q,g), gLeft=face(g,'left-guide'), gRight=face(g,'right-guide'), cap=face(g,'cassette-front');
  const g0=vec(gLeft.quad[0],wall(-50,0)), g1=vec(gRight.quad[0],wall(W,0)), c0=vec(cap.quad[0],wall(-50,-180));
  assert.ok(size(g0)>.4&&size(c0)>2,'both adjacent windows must display some depth');
  close(g0,g1);
  close(c0,{x:g0.x*180/25,y:g0.y*180/25});
  const height=(size(vec(q[3],q[0]))+size(vec(q[2],q[1])))/2;
  assert.ok(size(c0)<=height/H*180*.5+1e-8,'unknown-scale cassette relief may not dominate the face');
  close(face(g,'curtain').quad[0],q[0]);
  assert.ok(g.faces.filter(f=>f.name==='cassette-side').length<=2,'hidden faces must not be painted');
  assert.ok(g.faces.some(f=>f.name.startsWith('left-guide-side-')));
  assert.ok(g.faces.some(f=>f.name.startsWith('right-guide-side-')));
  directions.push({x:g0.x/size(g0),y:g0.y/size(g0)});
 }
 assert.ok(directions[0].x*directions[1].x+directions[0].y*directions[1].y>.96,'visible depth should run the same way across the two windows');
});

test('for both oblique windows the recess hides the far rail without painting the lintel or jamb',()=>{
 const rgb=Buffer.alloc(1264*1090*3,170),alpha=Buffer.alloc(1264*1090,255);
 for(const q of [first,second]){
  const g=rolluikComponentGeometry(q,'IN_DE_DAG',iw,ih,hints),W=g.frameWidthBasis,wall=wallFrame(q,g);
  const cap=face(g,'cassette-front'), guides=[face(g,'left-guide'),face(g,'right-guide')];
  // Recover the common recessed displacement. Without parallax the box
  // starts at y=0 and the tracks at y=180, all at full opening width.
  const shift=vec(cap.quad[0],wall(0,0));
  close(vec(cap.quad[1],wall(W,0)),shift);
  close(vec(cap.quad[3],wall(0,180)),shift);
  close(vec(guides[0].quad[0],wall(0,180)),shift);
  close(vec(guides[1].quad[1],wall(W,180)),shift);
  const leftEdge=q[3],leftTop=q[0],rightEdge=q[1],rightBottom=q[2];
  const inner=(a,b,p)=>((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x))/Math.hypot(b.x-a.x,b.y-a.y);
  assert.ok(inner(leftEdge,leftTop,guides[0].quad[0])<0,'the far rail is partly occluded');
  assert.ok(inner(rightEdge,rightBottom,guides[1].quad[1])>0,'the original wall stays visible on the near side');
  const rendered=renderRolluikComponents(rgb,alpha,g,iw,ih);
  let count=0;
  rendered.alpha.forEach((value,i)=>{
   if(!value)return;count++;
   const p={x:rendered.left+i%rendered.width+.5,y:rendered.top+Math.floor(i/rendered.width)+.5};
   for(let j=0;j<4;j++)assert.ok(inner(q[j],q[(j+1)%4],p)>=-1e-7,'no product pixel outside the opening');
  });
  assert.ok(count>0);
 }
});

test('outside rail feet are entirely outside the traced opening and flank the wall return of the box',()=>{
 for(const q of [first,second]){
  const g=rolluikComponentGeometry(q,mount,iw,ih,hints,ref), W=g.frameWidthBasis,H=g.frameHeightBasis,wall=wallFrame(q,g);
  const left=face(g,'left-guide-wall-foot'),right=face(g,'right-guide-wall-foot'),back=face(g,'cassette-wall-return'),cap=face(g,'cassette-front');
  const expectedLeft=[wall(-50,0),q[0],q[3],wall(-50,H)];
  const expectedRight=[q[1],wall(W+50,0),wall(W+50,H),q[2]];
  left.quad.forEach((p,i)=>close(p,expectedLeft[i]));
  right.quad.forEach((p,i)=>close(p,expectedRight[i]));
  close(back.quad[3],left.quad[0]);close(back.quad[2],right.quad[1]);
  assert.ok(left.shade>0&&right.shade>0&&back.shade>0);
  assert.equal(face(g,'left-guide').shade,1);
  assert.equal(face(g,'right-guide').shade,1);
  // Same width in the wall and front projection; no extra unsupported cap width.
  close(vec(cap.quad[2],cap.quad[3]),vec(right.quad[1],left.quad[0]));
  const inside=rolluikComponentGeometry(q,'IN_DE_DAG',iw,ih,hints);
  assert.ok(!inside.faces.some(f=>f.name.includes('-wall-')));
 }
});

test('estimated 7cm recess leaves 11cm of the fixed 18cm box in front, not the rails',()=>{
 const g=rolluikComponentGeometry(first,'IN_DE_DAG',iw,ih,hints,undefined,70);
 assert.equal(g.recessDepthMm,70);assert.equal(g.cassetteOutsetMm,110);
 assert.equal(g.dimensions.cassetteDepth,180);assert.equal(g.dimensions.cassetteHeight,180);assert.equal(g.dimensions.guideDepth,25);
 assert.equal(face(g,'cassette-front').headOnlyClip,true);
 assert.ok(g.faces.some(f=>f.name.startsWith('cassette-front-outward-side-')));
 assert.ok(g.faces.some(f=>f.name.startsWith('cassette-front-recess-side-')));
 for(const f of g.faces.filter(f=>f.name.includes('guide')))assert.equal(f.headOnlyClip,undefined);
 const rgb=Buffer.alloc(1264*1090*3,170),alpha=Buffer.alloc(1264*1090,255);
 const result=renderRolluikComponents(rgb,alpha,g,iw,ih);
 const insideEdge=(a,b,x,y)=>(b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x);
 let outside=0;
 result.alpha.forEach((value,i)=>{
   if(!value)return;
   const x=result.left+i%result.width+.5,y=result.top+Math.floor(i/result.width)+.5;
   assert.ok(insideEdge(first[0],first[1],x,y)>=-1e-8,'the lintel cannot be painted over');
   if(first.some((p,j)=>insideEdge(p,first[(j+1)%4],x,y)<0))outside++;
 });
 assert.ok(outside>0,'the exposed part must not be clipped away at the side of the recess');
});

test('each recess has an independent estimate; no stand-in or change to wall mounting',()=>{
 for(const [input,expected] of [[0,180],[100,80],[180,0],[220,0]]){
   const g=rolluikComponentGeometry(second,'IN_DE_DAG',iw,ih,hints,undefined,input);
   assert.equal(g.cassetteOutsetMm,expected);
   assert.equal(Boolean(face(g,'cassette-front').headOnlyClip),expected>0);
 }
 const unknown=rolluikComponentGeometry(second,'IN_DE_DAG',iw,ih,hints);
 assert.equal(unknown.recessDepthMm,undefined);
 assert.ok(unknown.notes.some(n=>n.includes('uitsteekt, is onbekend')));
 const wall=rolluikComponentGeometry(second,'OP_DE_DAG',iw,ih,hints,ref);
 assert.deepEqual(rolluikComponentGeometry(second,'OP_DE_DAG',iw,ih,hints,ref,70),wall);
});
