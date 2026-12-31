import test from 'node:test';
import assert from 'node:assert/strict';
import {rolluikComponentGeometry,renderRolluikComponents} from '../.test-build/lib/rolluik-components.js';

test('contact shadow falls off under the cassette and beside guides without extending the silhouette',()=>{
 const q=[{x:100,y:150},{x:500,y:150},{x:500,y:900},{x:100,y:900}];
 const rgb=Buffer.alloc(1264*1090*3,200),alpha=Buffer.alloc(1264*1090,255);
 for(const mode of ['OP_DE_DAG','IN_DE_DAG']){
   const g=rolluikComponentGeometry(q,mode,600,1000,{scaleSource:'unknown',courseUnit:null});
   const r=renderRolluikComponents(rgb,alpha,g,600,1000);
   const sample=(x,y)=>r.rgb[((y-r.top)*r.width+x-r.left)*3];
   const {x,y}=g.faces.find(f=>f.name==='curtain').quad[0];
   assert.ok(sample(300,y+4)<sample(300,y+40));
   assert.ok(sample(x+2,500)<sample(300,500));
   assert.equal(sample(300,500),200);
   assert.equal(r.left,mode==='OP_DE_DAG'?75:100);
   assert.equal(r.alpha[(500-r.top)*r.width+300-r.left],255);
 }
});
