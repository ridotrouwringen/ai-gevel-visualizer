import test from 'node:test';
import assert from 'node:assert/strict';
import {scaleNeighbour} from '../.test-build/lib/rolluik-reference.js';
const windowAt=(number,x,layers)=>({number,quad:[[x,20],[x+100,20],[x+100,320],[x,320]].map(([x,y])=>({x,y})),support:layers?2:1,hints:{courseUnit:layers?1/layers:null}});
test('a later clear neighbour can supply scale, never a missing or conflicting count',()=>{
 const a=windowAt(1,0,0),b=windowAt(2,150,40),c=windowAt(3,300,41);
 assert.equal(scaleNeighbour(a,[a,c,b]),b);
 assert.equal(scaleNeighbour(a,[b,c,a]),b);
 assert.equal(scaleNeighbour(b,[a,b,c]),undefined);
 assert.equal(scaleNeighbour(a,[a,windowAt(4,150,0)]),undefined);
 assert.equal(scaleNeighbour(a,[a,b,windowAt(4,300,20)]),undefined);
 c.quad[1].y+=65;
 assert.equal(scaleNeighbour(a,[a,c]),undefined);
});
