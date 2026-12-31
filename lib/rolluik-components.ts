import { TEST_COURSE_HEIGHT_MM, SLAT_HEIGHT_MM } from './masonry-scale';
import { inReferencePlane } from './rolluik-reference';
import { perspectiveWarpRgba, projectHomography, unitQuadHomography, type PerspectivePoint as Point } from './perspective-warp';
import type { MetricHints } from './facade-metric-hints';
import type { MountingMode } from '../types/visualizer';

// Product-owner specification, 20 October 2026. Approved material retained;
// its 45mm visual allowance is not an approved manufacturing specification.
export const COMPONENT_DIMENSIONS = { cassetteHeight:180, cassetteDepth:180, guideWidth:50, guideDepth:25, bottomAllowance:45, slatHeight:SLAT_HEIGHT_MM } as const;
type XYZ = [number,number,number];
type Face = { name:string; quad:Point[]; visibleQuad?:Point[]; cut?:[Point,Point,Point]; texture:[number,number,number,number]; shade?:number; headOnlyClip?:boolean };
export type ComponentGeometry = {
  faces:Face[]; clipQuad?:Point[]; recessDepthMm?:number; cassetteOutsetMm?:number; frameWidthBasis:number; frameHeightBasis:number;
  scaleSource:MetricHints['scaleSource']; cameraStatus:'assumed'|'unavailable'; metricStatus:'indicative';
  dimensions:typeof COMPONENT_DIMENSIONS; notes:string[]; curtainTextureRows?:number; referenceStatus?:'shared'|'separate-plane'|'unscaled';
};
const length = (v:number[]) => Math.hypot(...v);
const dot = (a:number[],b:number[]) => a.reduce((s,v,i)=>s+v*b[i],0);
const cross = (a:number[],b:number[]) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

/** Camera hypothesis: centred principal point, square pixels, rectangular frame.
 * Admissibility is not calibration or confidence. Invalid/ill-conditioned poses
 * do not get an invented camera or outward projection.
 */
function camera(h:number[],iw:number,ih:number,H:number){
  const a=[h[0]-iw/2*h[6],h[3]-ih/2*h[6]], b=[h[1]-iw/2*h[7],h[4]-ih/2*h[7]];
  const denominator=h[6]*h[7];
  if(Math.abs(denominator)<1e-12)return null;
  const f2=-dot(a,b)/denominator,f=Math.sqrt(f2);
  if(!Number.isFinite(f)||f<iw*.2||f>iw*5)return null;
  const u=[a[0]/f,a[1]/f,h[6]],v=[b[0]/f,b[1]/f,h[7]],nu=length(u),nv=length(v);
  const r1=u.map(x=>x/nu),r2=v.map(x=>x/nv),r3=cross(r1,r2),t=[(h[2]-iw/2)/f,(h[5]-ih/2)/f,1].map(x=>x*H/nv);
  const W=H*nu/nv;
  const project=(p:XYZ)=>{
    const c=r1.map((r,i)=>r*p[0]+r2[i]*p[1]-r3[i]*p[2]+t[i]);
    if(c[2]<=1e-6||!c.every(Number.isFinite))throw Error('Product kruist de camera.');
    return {x:iw/2+f*c[0]/c[2],y:ih/2+f*c[1]/c[2]};
  };
  return {W,project};
}

// A local style scale cannot justify full perspective extrusion. Keep a
// bounded visual relief, proportional to this window, independent of earlier
// selections. The known-depth product dimensions are not photo measurements.
const MAX_INDICATIVE_DEPTH_PER_HEIGHT = .5;
function indicativeDepthDirection(points:Point[],iw:number,ih:number){
  const h=unitQuadHomography(points);
  if(Math.abs(h[6])+Math.abs(h[7])<1e-8)return null;
  const f=.9*iw;
  const u=[(h[0]-iw/2*h[6])/f,(h[3]-ih/2*h[6])/f,h[6]];
  const v=[(h[1]-iw/2*h[7])/f,(h[4]-ih/2*h[7])/f,h[7]];
  const normal=cross(u,v),n=length(normal);
  if(!Number.isFinite(n)||n<1e-12||normal[2]<=0)return null;
  const x=points.reduce((sum,p)=>sum+p.x/4,0),y=points.reduce((sum,p)=>sum+p.y/4,0);
  const dx=((x-iw/2)/f*normal[2]-normal[0])/n;
  const modelDy=((y-ih/2)/f*normal[2]-normal[1])/n;
  const slope=Math.atan2(points[1].y-points[0].y+points[2].y-points[3].y,
    points[1].x-points[0].x+points[2].x-points[3].x);
  // Near-parallel verticals don't provide a stable pitch. In that case the
  // slope of the horizontal frame edges supplies a modest visual vertical cue.
  const pitchEvidence=Math.min(1,Math.abs(h[7])/.025);
  const dy=modelDy*pitchEvidence-Math.sin(slope)*dx*(1-pitchEvidence);
  const size=Math.hypot(dx,dy);
  if(!Number.isFinite(size)||size<1e-5)return null;
  const factor=Math.min(1,MAX_INDICATIVE_DEPTH_PER_HEIGHT/size);
  return {x:dx*factor,y:dy*factor};
}

// Estimate one bounded normal over the widest aligned pair on this wall.
// Use the span only for relief. Each window retains its own anchors and scale.
export function wallRelief(q:Point[],windows:Point[][],iw:number,ih:number){
  const spans:Point[][]=[];
  for(const other of windows){
    const [l,r]=q[0].x<other[0].x?[q,other]:[other,q];
    if(l[1].x>=r[0].x)continue;
    const span=[l[0],r[1],r[2],l[3]];
    try{
      if(!inReferencePlane(span,l)||!inReferencePlane(span,r))continue;
      const aligned=[l,r].every(w=>[0,2].every(i=>{
        const angle=(a:Point[])=>Math.atan2(a[i+1].y-a[i].y,a[i+1].x-a[i].x);
        return Math.abs(angle(w)-angle(span))<.055;
      }));
      if(aligned)spans.push(span);
    }catch{continue;}
  }
  const span=spans.sort((a,b)=>(b[1].x-b[0].x)-(a[1].x-a[0].x))[0];
  if(!span)return null;
  const d=indicativeDepthDirection(span,iw,ih);
  if(!d)return null;
  // A span widening towards the sill has verticals converging above.
  // Keep the underside visible when the assumed focal length reverses pitch.
  const width=(a:Point,b:Point)=>Math.abs(a.x-b.x);
  const convergence=(width(span[2],span[3])-width(span[0],span[1]))/
    Math.abs(span[3].y-span[0].y);
  if(convergence>.01&&d.y>=0){
    const slope=(span[1].y-span[0].y)/(span[1].x-span[0].x);
    return {x:d.x,y:-Math.min(Math.sqrt(Math.max(0,.25-d.x*d.x)),Math.abs(slope*d.x)+Math.abs(d.y))};
  }
  return d;
}

export function rolluikComponentGeometry(quad:Point[],mode:MountingMode,iw:number,ih:number,hints:MetricHints,reference?:{quad:Point[];hints:MetricHints;mountingMode:MountingMode},recessDepthMm?:number,sharedDirection?:Point|null):ComponentGeometry{
  if(mode!=='OP_DE_DAG'&&mode!=='IN_DE_DAG')throw Error('Ongeldige montagemethode.');
  if(quad.length!==4||quad.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))throw Error('Vier geldige kozijnpunten vereist.');
  for(let i=0;i<4;i++){
    const a=quad[i],b=quad[(i+1)%4],c=quad[(i+2)%4];
    if((b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x)<=1e-8)throw Error('Ongeldige kozijncontour.');
  }
  const h=unitQuadHomography(quad);let scaleSource=hints.scaleSource;
  let known=scaleSource!=='unknown'&&hints.courseUnit!==null&&Number.isFinite(hints.courseUnit)&&hints.courseUnit>0;
  if(!known)scaleSource='unknown';
  // 1500 is an explicitly unmeasured style basis when no repeat cue exists.
  // It must never be emitted as a measured frame height.
  let H=known?TEST_COURSE_HEIGHT_MM/hints.courseUnit!:1500;
  const screenW=(length([quad[1].x-quad[0].x,quad[1].y-quad[0].y])+length([quad[2].x-quad[3].x,quad[2].y-quad[3].y]))/2;
  const screenH=(length([quad[3].x-quad[0].x,quad[3].y-quad[0].y])+length([quad[2].x-quad[1].x,quad[2].y-quad[1].y]))/2;
  let pose=camera(h,iw,ih,H),W=pose?.W??H*screenW/screenH;
  let referenceHeight=H,referenceMode=mode,referenceStatus:ComponentGeometry['referenceStatus'];
  if(reference){
    const plane=inReferencePlane(reference.quad,quad);
    // An unmeasured style basis is not a calibration. Extrapolating it to a
    // smaller frame can make a fixed 180mm box disproportionately large.
    const unscaledSmaller=!!plane&&reference.hints.scaleSource==='unknown'&&!known&&plane.height<1;
    if(plane&&!unscaledSmaller&&(reference.hints.scaleSource!=='unknown'||!known)&&!(scaleSource==='masonry-count-60mm-assumption'&&reference.hints.scaleSource==='repetition-60mm-assumption')){
      const base=rolluikComponentGeometry(reference.quad,reference.mountingMode,iw,ih,reference.hints);
      referenceHeight=base.frameHeightBasis;referenceMode=reference.mountingMode;
      H=referenceHeight*plane.height;W=base.frameWidthBasis*plane.width;
      scaleSource=base.scaleSource;known=scaleSource!=='unknown';referenceStatus='shared';
      const referencePose=camera(unitQuadHomography(reference.quad),iw,ih,referenceHeight);
      const origin=[plane.x*base.frameWidthBasis,plane.y*referenceHeight];
      pose=plane.x===0&&plane.y===0&&plane.width===1&&plane.height===1?referencePose:referencePose?{W,project:(p:XYZ)=>{
        const wall=projectHomography(h,{x:p[0]/W,y:p[1]/H});
        const front=referencePose.project([origin[0]+p[0],origin[1]+p[1],p[2]]),back=referencePose.project([origin[0]+p[0],origin[1]+p[1],0]);
        return {x:wall.x+front.x-back.x,y:wall.y+front.y-back.y};
      }}:null;
    }else if(!plane)referenceStatus='separate-plane';
    else if(unscaledSmaller)referenceStatus='unscaled';
  }
  const notes=['Indicatieve preview: schaal en camerahoek zijn niet gevalideerd. Geen maatberekening.'];
  notes.push(scaleSource==='masonry-count-60mm-assumption'?'Schaal uit getelde steenlagen: testuitgangspunt 60 mm per laag inclusief voeg. Kast 180 mm hoog en diep (3 lagen); lamellen 45 mm (¾ laag).':known?'De verhouding is gebaseerd op herhaling in de gevel met een aangenomen laaghoogte van 6 cm.':'Geen bruikbare schaalreferentie gevonden; productmaten worden alleen als visuele verhouding getoond.');
  if(referenceStatus==='shared')notes.push('Kast, geleiders en lamellen gebruiken dezelfde vaste verhouding op dit gevelvlak.');
  if(referenceStatus==='unscaled')notes.push('Geen betrouwbare gedeelde schaal gevonden; dit kleinere kozijn gebruikt een eigen indicatieve verhouding.');
  if(referenceStatus==='separate-plane')notes.push('Een gedeelde schaal kon niet betrouwbaar worden bepaald; dit kozijn gebruikt een eigen indicatieve verhouding.');
  if(!Number.isFinite(H)||H<400||H>15000||!Number.isFinite(W)||W<250||W>20000)throw Error('De geschatte schaal is niet bruikbaar. Kies een duidelijker kozijn.');
  const rect=(x0:number,y0:number,x1:number,y1:number,z=0):XYZ[]=>[[x0,y0,z],[x1,y0,z],[x1,y1,z],[x0,y1,z]];
  const planar=(p:XYZ)=>projectHomography(h,{x:p[0]/W,y:p[1]/H});
  const depthKnown=mode==='IN_DE_DAG'&&typeof recessDepthMm==='number'&&Number.isFinite(recessDepthMm)&&recessDepthMm>=0&&recessDepthMm<=500;
  const cassetteOutsetMm=depthKnown?Math.max(0,COMPONENT_DIMENSIONS.cassetteDepth-recessDepthMm!):undefined;
  const reliefDirection=mode==='OP_DE_DAG'?(sharedDirection??(!known||!pose?indicativeDepthDirection(quad,iw,ih):null)):null;
  const projectRelief=(p:XYZ)=>{
    const wall=planar(p),d=screenH/H*p[2];
    return {x:wall.x+d*reliefDirection!.x,y:wall.y+d*reliefDirection!.y};
  };
  // Mounting anchors always remain on the wall for outside mounting;
  // the depth displaces the front, not the anchoring plane.
  const make=(depth:boolean)=>{
    const faces:Face[]=[],P=depth?(reliefDirection?projectRelief:pose?.project??planar):planar;
    const add=(name:string,points:XYZ[],texture:Face['texture'],shade?:number)=>faces.push({name,quad:points.map(P),texture,...(shade===undefined?{}:{shade})});
    const inside=mode==='IN_DE_DAG',g=COMPONENT_DIMENSIONS.guideWidth,b=COMPONENT_DIMENSIONS.bottomAllowance,box=COMPONENT_DIMENSIONS.cassetteHeight;
    if(inside){
      // The traced opening is the front occlusion boundary. Mount the
      // assembly inside it, without shrinking the aperture or faking a
      // top gap. The product keeps its depth even when partly hidden.
      const direction=indicativeDepthDirection(quad,iw,ih);
      const projectInside=(p:XYZ)=>{
        const wall=planar(p),d=screenH/H*p[2];
        return direction?{x:wall.x+d*direction.x,y:wall.y+d*direction.y}:wall;
      };
      const part=(name:string,points:XYZ[],texture:Face['texture'],shade?:number)=>{
        // In front of the wall the product can extend sideways in the image.
        // Keep the upper lintel edge visible in this indicative preview.
        const headOnlyClip=depthKnown&&points.some(p=>p[2]>0);
        faces.push({name,quad:points.map(projectInside),texture,...(shade===undefined?{}:{shade}),...(headOnlyClip?{headOnlyClip}:{} )});
      };
      const z=depthKnown?COMPONENT_DIMENSIONS.guideDepth-recessDepthMm!:-COMPONENT_DIMENSIONS.guideDepth;
      const prism=(name:string,front:XYZ[],thickness:number,texture:Face['texture'],side:Face['texture'],opaque:boolean)=>{
        const back=front.map(([x,y,d])=>[x,y,d-thickness] as XYZ);
        if(direction){
          for(const [i,j,tone] of [[0,1,1.08],[1,2,.80],[2,3,.68],[3,0,.86]]){
            const points=[back[i],back[j],front[j],front[i]],q=points.map(projectInside);
            const area=q.reduce((sum,p,k)=>sum+p.x*q[(k+1)%4].y-p.y*q[(k+1)%4].x,0)/2;
            if(area<=.1)continue;
            if(depthKnown&&back[i][2]<0&&front[i][2]>0){
              const lipI:XYZ=[back[i][0],back[i][1],0],lipJ:XYZ=[back[j][0],back[j][1],0];
              part(`${name}-recess-side-${i}`,[back[i],back[j],lipJ,lipI],side,tone);
              part(`${name}-outward-side-${i}`,[lipI,lipJ,front[j],front[i]],side,tone);
            }else part(`${name}-recess-side-${i}`,points,side,tone);
          }
        }
        part(name,front,texture,opaque?1:undefined);
      };
      part('curtain',rect(g,box,W-g,H-b,z),[76,150,1111,885]);
      part('bottom',rect(g,H-b,W-g,H,z),[76,1035,1111,54]);
      prism('left-guide',rect(0,box,g,H,z),COMPONENT_DIMENSIONS.guideDepth,[36,173,30,887],[43,173,16,887],true);
      prism('right-guide',rect(W-g,box,W,H,z),COMPONENT_DIMENSIONS.guideDepth,[1200,173,30,887],[1207,173,16,887],true);
      prism('cassette-front',rect(0,0,W,box,depthKnown?COMPONENT_DIMENSIONS.cassetteDepth-recessDepthMm!:z),COMPONENT_DIMENSIONS.cassetteDepth,[0,0,1264,150],[600,95,16,16],false);
      return faces;
    }
    const x0=0,x1=W,y0=0;
    add('curtain',rect(x0,y0,x1,H-b),[76,150,1111,885]);
    add('bottom',rect(x0,H-b,x1,H),[76,1035,1111,54]);
    // Both rail feet and the cassette use the same outer wall anchors.
    // These are the rail's 50 mm outside the opening, not an inset into it.
    const outerLeft=inside?0:-g,outerRight=inside?W:W+g;
    const guide=(name:string,left:number,right:number,texture:Face['texture'])=>{
      const back=rect(left,y0,right,H),front=back.map(p=>[p[0],p[1],COMPONENT_DIMENSIONS.guideDepth] as XYZ);
      // The supplied product photo has transparent outer edges and dark
      // recess pixels in the old guide crops. Use the actual metal strip
      // for wall-mounted rails, with a solid footprint under the front.
      const surface:Face['texture']=inside?texture:[name==='left-guide'?36:1200,173,30,887];
      if(!inside)add(`${name}-wall-foot`,back,surface,.84);
      if(depth&&!inside){
        // Outward extrusion from the wall. Positive projected winding selects
        // only camera-facing sides; hidden prism faces must not paint the curtain.
        for(const [i,j,tone] of [[0,1,1.08],[1,2,.78],[2,3,.68],[3,0,.86]]){
          const points=[back[i],back[j],front[j],front[i]],q=points.map(P);
          const signedArea=q.reduce((sum,p,k)=>sum+p.x*q[(k+1)%4].y-p.y*q[(k+1)%4].x,0)/2;
          if(signedArea>.1)add(`${name}-side-${i}`,points,[surface[0]+Math.floor((surface[2]-16)/2),surface[1],16,surface[3]],tone);
        }
      }
      add(name,depth&&!inside?front:back,surface,inside?undefined:1);
    };
    guide('left-guide',outerLeft,inside?g:0,[24,150,52,940]);
    guide('right-guide',inside?W-g:W,outerRight,[1187,150,52,940]);
    const back=rect(outerLeft,inside?0:-box,outerRight,inside?box:0);
    const front=back.map(p=>[p[0],p[1],inside?0:COMPONENT_DIMENSIONS.cassetteDepth] as XYZ);
    if(!inside){
      // A narrow solid return at the back joins both rails to the casing
      // even when a transparent antialiased edge from the asset overlaps it.
      add('cassette-wall-return',rect(outerLeft,-8,outerRight,0),[600,95,16,16],.77);
    }
    if(depth&&!inside){
      // The material changes at source row 98 of 150. Model a visual
      // 45-degree chamfer there, within the original dimension envelope.
      const seam=98,cut=box*(150-seam)/150;
      const knee=front.map(([x,,z])=>[x,-cut,z] as XYZ);
      const toe=front.map(([x,,z])=>[x,0,z-cut] as XYZ);
      for(const [i,j,tone] of [[0,1,1.12],[1,2,.82],[2,3,.65],[3,0,.92]]){
        const edge=i===2?toe:front;
        const points=[back[i],back[j],edge[j],edge[i]],q=points.map(P);
        const area=q.reduce((s,p,k)=>s+p.x*q[(k+1)%4].y-p.y*q[(k+1)%4].x,0)/2;
        if(area>.1){
          add('cassette-side',points,[600,95,16,16],tone);
          if(i===1||i===3)faces[faces.length-1].cut=[P(knee[i]),P(toe[i]),P(back[i])];
        }
      }
      // Keep quad as the full measurement envelope for existing clients.
      add('cassette-front',front,[0,0,1264,seam]);
      faces[faces.length-1].visibleQuad=[front[0],front[1],knee[1],knee[0]].map(P);
      const bevel=[knee[0],knee[1],toe[1],toe[0]],v=bevel.map(P);
      if(v.reduce((a,p,i)=>a+p.x*v[(i+1)%4].y-p.y*v[(i+1)%4].x,0)>.2)
        add('cassette-bevel',bevel,[0,seam,1264,150-seam],1);
    }else add('cassette-front',back,[0,0,1264,150]);
    return faces;
  };
  let faces:Face[],depthRendered=mode==='OP_DE_DAG'&&Boolean(reliefDirection||(known&&pose));
  try{
    faces=make(depthRendered);
    if(faces.some(f=>f.quad.some(p=>Math.abs(p.x)>iw*4||Math.abs(p.y)>ih*4)))throw Error('Onveilige projectie.');
  }catch{pose=null;depthRendered=false;W=H*screenW/screenH;faces=make(false);}
  if(mode==='OP_DE_DAG')notes.push(depthRendered?(reliefDirection?'Bak en geleiders liggen op het metselwerk. De getoonde diepte is indicatief (productmaten: 180 mm bak, 25 mm geleiders).':'Geleiders steken 25 mm uit vanaf het metselwerk; de zijkanten volgen het cameraperspectief.'):'De diepte van de kast en geleiders kan bij deze foto niet betrouwbaar worden geprojecteerd en is vlak weergegeven.');
  if(mode==='IN_DE_DAG')notes.push(depthKnown?`Geschatte neggediepte: ${recessDepthMm! / 10} cm. Bakdiepte: 18 cm. De bak steekt volgens deze schatting ${cassetteOutsetMm! / 10} cm vóór de gevel uit.`:'Geen neggediepte opgegeven: hoeveel de bak vóór de gevel uitsteekt, is onbekend. Deze weergave is geen controle of de bak past.');
  const bodyHeight=H-COMPONENT_DIMENSIONS.bottomAllowance-(mode==='IN_DE_DAG'?COMPONENT_DIMENSIONS.cassetteHeight:0);
  const referenceBody=referenceHeight-COMPONENT_DIMENSIONS.bottomAllowance-(referenceMode==='IN_DE_DAG'?COMPONENT_DIMENSIONS.cassetteHeight:0);
  const curtainTextureRows=scaleSource==='masonry-count-60mm-assumption'
    ?Math.max(2,Math.round(bodyHeight/COMPONENT_DIMENSIONS.slatHeight*(623/15)))
    :referenceStatus==='shared'?Math.max(2,Math.round(885*bodyHeight/referenceBody)):885;
  if(curtainTextureRows>12000)throw Error('De hoogteverhouding is te groot voor een betrouwbare preview.');
  return {faces,...(mode==='IN_DE_DAG'?{clipQuad:quad}:{}),...(depthKnown?{recessDepthMm,cassetteOutsetMm}:{}),curtainTextureRows,referenceStatus,frameWidthBasis:W,frameHeightBasis:H,scaleSource:known?scaleSource:'unknown',cameraStatus:pose?'assumed':'unavailable',metricStatus:'indicative',dimensions:COMPONENT_DIMENSIONS,notes};
}

/** One silhouette overlay, retaining source materials and reference lamella pitch.
 * Render bounds are clipped before allocation; individual face warps are bounded
 * too. Source RGB and alpha always follow the same crop and projection.
 */
export function renderRolluikComponents(rgb:Buffer,alpha:Buffer,geometry:ComponentGeometry,iw:number,ih:number,options?:{filterRgb?:boolean}){
  if(rgb.length!==1264*1090*3||alpha.length!==1264*1090)throw Error('Onbekende rolluikasset.');
  const all=geometry.faces.flatMap(f=>f.quad);
  const left=Math.max(0,Math.floor(Math.min(...all.map(p=>p.x)))),top=Math.max(0,Math.floor(Math.min(...all.map(p=>p.y))));
  const right=Math.min(iw,Math.ceil(Math.max(...all.map(p=>p.x)))+1),bottom=Math.min(ih,Math.ceil(Math.max(...all.map(p=>p.y)))+1);
  const width=Math.max(1,right-left),height=Math.max(1,bottom-top),out=Buffer.alloc(width*height*4);
  // The actual aperture cuts the render, not the physical parts. Keeping the
  // true extruded faces lets the wall hide the near profile naturally.
  const clip=geometry.clipQuad?.map((p,i,q)=>{
    const next=q[(i+1)%q.length],x=next.x-p.x,y=next.y-p.y;
    return {a:-y,b:x,c:y*p.x-x*p.y};
  });
  if(right<=left||bottom<=top)return {rgb:Buffer.alloc(3),alpha:Buffer.alloc(1),width:1,height:1,left:0,top:0};
  for(const face of geometry.faces){
    const faceClip=face.headOnlyClip?clip?.slice(0,1):clip;
    const side=face.cut && (([a,b,c])=>{
      const dist=(x:number,y:number)=>(b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x);
      const sign=Math.sign(dist(c.x,c.y));
      return (x:number,y:number)=>sign*dist(x,y)<0;
    })(face.cut);
    const [x,y,w,sourceHeight]=face.texture,hh=face.name==='curtain'?(geometry.curtainTextureRows??sourceHeight):sourceHeight;
    const crgb=Buffer.alloc(w*hh*3),ca=Buffer.alloc(w*hh);
    // Soft daylight occlusion in product coordinates, before perspective.
    // The box shades the curtain, the shallow rails shade its edges.
    const curtain=face.name==='curtain';
    const rail=face.name==='left-guide'||face.name==='right-guide';
    const body=geometry.frameHeightBasis-COMPONENT_DIMENSIONS.bottomAllowance-
      (geometry.clipQuad?COMPONENT_DIMENSIONS.cassetteHeight:0);
    const opening=geometry.frameWidthBasis-(geometry.clipQuad?2*COMPONENT_DIMENSIONS.guideWidth:0);
    // Panel including its frame. Offsets are visual defaults in mm.
    const cassette=face.name==='cassette-front';
    const boxWidth=geometry.frameWidthBasis+(geometry.clipQuad?0:2*COMPONENT_DIMENSIONS.guideWidth);
    const panelLeft=Math.min(25,(boxWidth-400)/2);
    const edgeLight=new Float32Array(w).fill(1);
    if(curtain)for(let i=0;i<w;i++){
      const gap=Math.min(i+.5,w-i-.5)*opening/w;
      edgeLight[i]=1-.21*Math.exp(-gap/(COMPONENT_DIMENSIONS.guideDepth*.44));
    }
    for(let yy=0;yy<hh;yy++){
      const below=(yy+.5)/hh*(curtain?body:body+COMPONENT_DIMENSIONS.bottomAllowance);
      const light=curtain||rail?1-(rail ? .20 : .32)*Math.exp(-below/(COMPONENT_DIMENSIONS.cassetteDepth*.32)):1;
      for(let xx=0;xx<w;xx++){
      // Rows 203 and 826 match on a slat shoulder, 15 pitches apart.
      // The dark bottom seal at rows 872–884 must never enter the loop.
      const row=face.name==='curtain'&&hh>sourceHeight&&yy>=826
        ?203+(yy-826)%623:yy;
      let s=(y+row)*1264+x+xx;
      if(cassette){
        // Remove the baked-in panel and shadow using bare metal on the same row.
        if(xx>=10&&xx<560&&yy>=21&&yy<98)s=yy*1264+560+xx;
        const u=((xx+.5)*boxWidth/w-panelLeft)/400;
        const v=((yy+.5)*COMPONENT_DIMENSIONS.cassetteHeight/150-30)/60;
        if(boxWidth>=400&&u>=0&&u<1&&v>=0&&v<1)
          s=(23+Math.floor(v*65))*1264+20+Math.floor(u*520);
      }
      const d=yy*w+xx;ca[d]=face.shade===undefined?alpha[s]:255;
      for(let c=0;c<3;c++)crgb[d*3+c]=Math.min(255,Math.round(rgb[s*3+c]*(face.shade??1)*light*edgeLight[xx]));
    }
    }
    const warped=perspectiveWarpRgba(crgb,ca,w,hh,face.visibleQuad??face.quad,{left,top,right,bottom},options?.filterRgb);
    for(let yy=0;yy<warped.height;yy++)for(let xx=0;xx<warped.width;xx++){
      const dx=warped.offsetX+xx-left,dy=warped.offsetY+yy-top;if(dx<0||dy<0||dx>=width||dy>=height)continue;
      if(side?.(dx+left+.5,dy+top+.5))continue;
      if(faceClip?.some(e=>e.a*(dx+left+.5)+e.b*(dy+top+.5)+e.c<0))continue;
      const s=(yy*warped.width+xx)*4,d=(dy*width+dx)*4,sa=warped.rgba[s+3]/255,da=out[d+3]/255,a=sa+da*(1-sa);
      if(!a)continue;
      for(let c=0;c<3;c++)out[d+c]=Math.round((warped.rgba[s+c]*sa+out[d+c]*da*(1-sa))/a);
      out[d+3]=Math.round(a*255);
    }
  }
  const productRgb=Buffer.alloc(width*height*3),productAlpha=Buffer.alloc(width*height);
  for(let i=0;i<productAlpha.length;i++){productAlpha[i]=out[i*4+3];for(let c=0;c<3;c++)productRgb[i*3+c]=out[i*4+c];}
  return {rgb:productRgb,alpha:productAlpha,width,height,left,top};
}

// Read repeated horizontal edges above the openings, independently of clicks.
export function alignWallHeads(rows:{q:Point[],g:ComponentGeometry}[],gray:Uint8Array,w:number,h:number){
  const sorted=rows.filter(r=>!r.g.clipQuad).sort((a,b)=>a.q[0].x-b.q[0].x);
  const height=(q:Point[])=>((q[3].y-q[0].y)+(q[2].y-q[1].y))/2;
  const cap=(r:typeof rows[number])=>r.g.faces.find(f=>f.name==='cassette-front')!.quad;
  for(let i=0;i<sorted.length-1;i++){
    const a=sorted[i],group=[a];
    for(const b of sorted.slice(i+1)){
      if(!wallRelief(a.q,[b.q],w,h))continue;
      group.push(b);
    }
    if(group.length<2)continue;
    const b=group[group.length-1],left=a.q[0],right=b.q[1],span=right.x-left.x;
    const H=Math.min(...group.map(r=>height(r.q)));
    if(H<80||span<80)continue;
    const approx=(right.y-left.y)/span;
    const step=Math.max(1,Math.round(H/480)),scores:number[]=[];
    for(let k=-40;k<=40;k++){
      const m=approx+k*.002;
      let score=0;
      for(let j=0;j<90;j++){
        let sum=0,n=0;
        for(let l=0;l<100;l++){
          const x=Math.round(left.x+span*l/100),y=Math.round(left.y+m*(x-left.x)-H*(.10+j*.0025));
          if(y<step||y>=h-step||x<0||x>=w)continue;
          sum+=Math.max(-65,Math.min(65,gray[(y+step)*w+x]-gray[(y-step)*w+x]));
          n++;
        }
        if(n>=85)score+=Math.abs(sum/n);
      }
      scores.push(score/90);
    }
    const peak=Math.max(...scores),index=scores.indexOf(peak);
    if(peak<5||index===0||index===80||peak<1.35*scores.reduce((s,x)=>s+x,0)/81)continue;
    // The top edge is below the sampled masonry. Allow for convergence
    // towards the sill using the slope of the two outer bottom anchors.
    const bottom=(b.q[2].y-a.q[3].y)/(b.q[2].x-a.q[3].x);
    const measured=approx+(index-40)*.002;
    const m=measured+(bottom-measured)*.12;
    const level=(p:Point)=>p.y-m*p.x;
    const heads=group.flatMap(r=>r.q.slice(0,2).map(level));
    const tops=group.flatMap(r=>cap(r).slice(0,2).map(level));
    if(Math.max(...heads)-Math.min(...heads)>.045*H||Math.max(...tops)-Math.min(...tops)>.05*H)continue;
    const target=Math.min(...tops);
    for(const r of group){
      const [u,v]=cap(r),[,,br,bl]=r.q;
      const move=(p:Point)=>{
        const x=(p.x-u.x)/(v.x-u.x);
        const base=bl.y+(br.y-bl.y)*(p.x-bl.x)/(br.x-bl.x);
        const top=u.y+x*(v.y-u.y);
        const join=r.q[0].y+(r.q[1].y-r.q[0].y)*(p.x-r.q[0].x)/(r.q[1].x-r.q[0].x);
        return {x:p.x,y:p.y+(target+m*p.x-top)*Math.min(1,(base-p.y)/(base-join))};
      };
      for(const f of r.g.faces){
        f.quad=f.quad.map(move);
        if(f.visibleQuad)f.visibleQuad=f.visibleQuad.map(move);
        if(f.cut)f.cut=[move(f.cut[0]),move(f.cut[1]),move(f.cut[2])];
      }
      r.g.notes.push('Bakken uitgelijnd op één montagelijn met de gevelrichting boven de kozijnen.');
    }
    for(const r of group.slice(1))sorted.splice(sorted.indexOf(r),1);
  }
}
