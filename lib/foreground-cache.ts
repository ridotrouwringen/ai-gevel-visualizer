import { createHash } from "node:crypto";

// Bounded, short-lived per-worker cache. Colour/mount/selection changes share
// the same photograph analysis; no photos or tokens are retained in the key.
const cache = new Map<string, { until: number; value: Promise<Buffer | null> }>();
export function cachedForeground(image: string, load: () => Promise<Buffer | null>) {
  const key = createHash("sha256").update(image).digest("hex");
  const now = Date.now();
  for (const [k, entry] of cache) if (entry.until <= now) cache.delete(k);
  const existing = cache.get(key);
  if (existing) return existing.value;
  if (cache.size >= 4) cache.delete(cache.keys().next().value!);
  const value = load().catch(error => { cache.delete(key); throw error; });
  cache.set(key, {until: now + 10 * 60_000, value});
  return value;
}

// Conservative fallback for green foliage crossing a product boundary.
// Isolated green glass or reflections inside the opening are not foreground.
export function crossingLeaves(rgb:Buffer,coverage:Buffer,w:number,h:number){
  const n=w*h,mask=Buffer.alloc(n),state=new Uint8Array(n);
  for(let i=0;i<n;i++){
    const r=rgb[i*3],g=rgb[i*3+1],b=rgb[i*3+2];
    if(g>14&&g>r*1.04&&g>b*1.04&&2*g-r-b>=12)
      state[i]=g-r>=7&&g-b>=9?2:1;
  }
  const queue=new Int32Array(Math.min(n,Math.max(4096,Math.floor(n*.12))));
  for(let i=0;i<n;i++){
    if(!coverage[i]||!state[i])continue;
    let end=1,outside=0,strong=0,inside=0;
    queue[0]=i;
    const add=(j:number)=>{
      if(!state[j]||end>=queue.length)return;
      queue[end++]=j;
      if(state[j]===2)strong++;
      state[j]=0;
    };
    state[i]=0;
    for(let k=0;k<end;k++){
      const p=queue[k],x=p%w;
      if(coverage[p])inside++;else outside++;
      for(let d=-w;d<=w;d+=w){
        const j=p+d;
        if(j<0||j>=n)continue;
        if(x)add(j-1);
        if(d)add(j);
        if(x<w-1)add(j+1);
      }
    }
    if(end===queue.length||outside<15||inside<4||strong<12||strong<end*.14)continue;
    for(let k=0;k<end;k++)mask[queue[k]]=255;
  }
  // Close small gaps in shaded leaves without filling bright sky or glass.
  const expanded=Buffer.from(mask);
  for(let i=0;i<n;i++){
    if(!mask[i])continue;
    const x=i%w;
    for(let d=-2;d<=2;d++){
      const p=i+d*w;
      if(p>=0&&p<n)expanded.fill(255,p-Math.min(2,x),p+Math.min(3,w-x));
    }
  }
  for(let i=0;i<n;i++){
    if(!coverage[i]||mask[i]||!expanded[i]||rgb[3*i+1]>105)continue;
    const x=i%w;
    if(x<2||x>=w-2||i<2*w||i>=n-2*w)continue;
    if(expanded[i-2*w-2]&&expanded[i-2*w+2]&&expanded[i+2*w-2]&&expanded[i+2*w+2])mask[i]=255;
  }
  return mask;
}
