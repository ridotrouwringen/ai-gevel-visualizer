import { TEST_COURSE_HEIGHT_MM, SLAT_HEIGHT_MM } from './masonry-scale';
import { inReferencePlane } from './rolluik-reference';
import { perspectiveWarpRgba, projectHomography, unitQuadHomography, type PerspectivePoint as Point } from './perspective-warp';
import type { MetricHints } from './facade-metric-hints';
import type { MountingMode } from '../types/visualizer';

// Product-owner specification, 20 October 2026. Approved material retained;
// its 45mm visual allowance is not an approved manufacturing specification.
export const COMPONENT_DIMENSIONS = { cassetteHeight:180, cassetteDepth:180, guideWidth:50, guideDepth:25, bottomAllowance:45, slatHeight:SLAT_HEIGHT_MM } as const;
type XYZ = [number,number,number];
type Face = { name:string; quad:Point[]; texture:[number,number,number,number]; shade?:number };
export type ComponentGeometry = {
  faces:Face[]; frameWidthBasis:number; frameHeightBasis:number;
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

// Leave the photographed reveal visible when fitting inside the opening.
// This is an indicative inset, not a measured reveal or ordering clearance.
const insideTopInset=(H:number)=>Math.min(25,.035*H);
const insideSideInset=(W:number)=>Math.min(37.5,.075*W);

export function rolluikComponentGeometry(quad:Point[],mode:MountingMode,iw:number,ih:number,hints:MetricHints,reference?:{quad:Point[];hints:MetricHints;mountingMode:MountingMode}):ComponentGeometry{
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
  const reliefDirection=mode==='OP_DE_DAG'&&!known?indicativeDepthDirection(quad,iw,ih):null;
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
      const inset=insideSideInset(W),top=insideTopInset(H),guideTop=top+box;
      // No wall plane is extruded here. The 25 mm guide gets modest local
      // relief across the frame, leaving the original jamb visible even on
      // the camera-facing side. The lintel never serves as a mounting plane.
      const direction=indicativeDepthDirection(quad,iw,ih);
      const rawShift=(direction?.x??0)*COMPONENT_DIMENSIONS.guideDepth;
      const shift=Math.sign(rawShift)*Math.min(Math.abs(rawShift),inset/3);
      // The near reveal is visible in an oblique view. Do not invent a
      // matching strip of uncovered glass on the far side of the window.
      const farInset=Math.min(5,inset/4);
      const left=shift>0?farInset:inset,right=W-(shift<0?farInset:inset);
      add('curtain',rect(left+g,guideTop,right-g,H-b),[76,150,1111,885]);
      add('bottom',rect(left+g,H-b,right-g,H),[76,1035,1111,54]);
      const rail=(name:string,x0:number,x1:number,texture:Face['texture'])=>{
        const back=rect(x0,guideTop,x1,H);
        add(`${name}-frame-foot`,back,texture,.86);
        if(Math.abs(shift)>1e-6){
          const x=shift>0?x0:x1;
          add(`${name}-recess-side`,rect(Math.min(x,x+shift),guideTop,Math.max(x,x+shift),H),[texture[0]+7,texture[1],16,texture[3]],.8);
        }
        add(name,rect(x0+shift,guideTop,x1+shift,H),texture,1);
      };
      rail('left-guide',left,left+g,[36,173,30,887]);
      rail('right-guide',right-g,right,[1200,173,30,887]);
      const seatLeft=left+Math.min(0,shift),seatRight=right+Math.max(0,shift);
      add('cassette-front',rect(seatLeft,top,seatRight,guideTop),[0,0,1264,150]);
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
      for(const [i,j,tone] of [[0,1,1.12],[1,2,.82],[2,3,.65],[3,0,.92]]){
        const points=[back[i],back[j],front[j],front[i]],q=points.map(P);
        const area=q.reduce((s,p,k)=>s+p.x*q[(k+1)%4].y-p.y*q[(k+1)%4].x,0)/2;
        if(area>.1)add('cassette-side',points,[600,95,16,16],tone);
      }
    }
    add('cassette-front',depth?front:back,[0,0,1264,150]);
    return faces;
  };
  let faces:Face[],depthRendered=mode==='OP_DE_DAG'&&Boolean(known?pose:reliefDirection);
  try{
    faces=make(depthRendered);
    if(faces.some(f=>f.quad.some(p=>Math.abs(p.x)>iw*4||Math.abs(p.y)>ih*4)))throw Error('Onveilige projectie.');
  }catch{pose=null;depthRendered=false;W=H*screenW/screenH;faces=make(false);}
  if(mode==='OP_DE_DAG')notes.push(depthRendered?(reliefDirection?'Bak en geleiders liggen op het metselwerk. De getoonde diepte is indicatief (productmaten: 180 mm bak, 25 mm geleiders).':'Geleiders steken 25 mm uit vanaf het metselwerk; de zijkanten volgen het cameraperspectief.'):'De diepte van de kast en geleiders kan bij deze foto niet betrouwbaar worden geprojecteerd en is vlak weergegeven.');
  if(mode==='IN_DE_DAG')notes.push('De bak zit boven in het kozijn, onder de latei. De geleiders blijven op het kozijn en de negge blijft zichtbaar. De getoonde diepte is indicatief.');
  const bodyHeight=H-COMPONENT_DIMENSIONS.bottomAllowance-(mode==='IN_DE_DAG'?COMPONENT_DIMENSIONS.cassetteHeight+insideTopInset(H):0);
  const referenceBody=referenceHeight-COMPONENT_DIMENSIONS.bottomAllowance-(referenceMode==='IN_DE_DAG'?COMPONENT_DIMENSIONS.cassetteHeight+(mode==='IN_DE_DAG'?insideTopInset(referenceHeight):0):0);
  const curtainTextureRows=scaleSource==='masonry-count-60mm-assumption'
    ?Math.max(2,Math.round(bodyHeight/COMPONENT_DIMENSIONS.slatHeight*(623/15)))
    :referenceStatus==='shared'?Math.max(2,Math.round(885*bodyHeight/referenceBody)):885;
  if(curtainTextureRows>12000)throw Error('De hoogteverhouding is te groot voor een betrouwbare preview.');
  return {faces,curtainTextureRows,referenceStatus,frameWidthBasis:W,frameHeightBasis:H,scaleSource:known?scaleSource:'unknown',cameraStatus:pose?'assumed':'unavailable',metricStatus:'indicative',dimensions:COMPONENT_DIMENSIONS,notes};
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
  if(right<=left||bottom<=top)return {rgb:Buffer.alloc(3),alpha:Buffer.alloc(1),width:1,height:1,left:0,top:0};
  for(const face of geometry.faces){
    const [x,y,w,sourceHeight]=face.texture,hh=face.name==='curtain'?(geometry.curtainTextureRows??sourceHeight):sourceHeight;
    const crgb=Buffer.alloc(w*hh*3),ca=Buffer.alloc(w*hh);
    for(let yy=0;yy<hh;yy++)for(let xx=0;xx<w;xx++){
      // Continue the approved curtain texture at its existing pitch. The lower
      // 623-source-pixel block contains 15 full lamella cycles; top details
      // remain once, and only additional rows repeat for a taller product.
      const row=yy<sourceHeight?yy:sourceHeight-623+(yy-sourceHeight)%623;
      const s=(y+row)*1264+x+xx,d=yy*w+xx;ca[d]=face.shade===undefined?alpha[s]:255;
      for(let c=0;c<3;c++)crgb[d*3+c]=Math.min(255,Math.round(rgb[s*3+c]*(face.shade??1)));
    }
    const warped=perspectiveWarpRgba(crgb,ca,w,hh,face.quad,{left,top,right,bottom},options?.filterRgb);
    for(let yy=0;yy<warped.height;yy++)for(let xx=0;xx<warped.width;xx++){
      const dx=warped.offsetX+xx-left,dy=warped.offsetY+yy-top;if(dx<0||dy<0||dx>=width||dy>=height)continue;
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
