import * as THREE from 'three';
import type { Floor } from '../model/types';
import { roomTop } from '../model/attic';
import { accentLines, type LightLine } from './accentLines';

// Spatial lookup in world coordinates, built once per edit. Lights do not
// enter the camera-dependent pool of shadow casters. WebGL 2, one sampler.
const WIDTH = 1024;
type Entry = { line: LightLine; elevation: number; bounds: THREE.Box3 };
export function packLines(floors: readonly Floor[]) {
  const entries: Entry[] = [],
    box = new THREE.Box3();
  for (const f of floors) {
    const height = roomTop(f);
    for (const line of accentLines(f)) {
      if (line.intensity <= 0) continue;
      const elevation = f.elevation / 100;
      const bounds = new THREE.Box3().setFromPoints([line.a, line.b]).expandByScalar(line.range);
      // Light must not pass through the structural floor or ceiling. Keep
      // fixtures deliberately mounted outside this storey in their own range.
      if (Math.min(line.a.y, line.b.y) >= 0) bounds.min.y = Math.max(bounds.min.y, -0.003);
      if (Math.max(line.a.y, line.b.y) <= height * 0.01) bounds.max.y = Math.min(bounds.max.y, height * 0.01 + 0.003);
      bounds.min.y += elevation;
      bounds.max.y += elevation;
      box.union(bounds);
      entries.push({ line, elevation, bounds });
    }
  }
  if (!entries.length) return;
  const span = box.getSize(new THREE.Vector3());
  if (!span.toArray().every((n) => Number.isFinite(n) && n > 0)) return;
  let cell = 0.52;
  const dims = span.clone().divideScalar(cell).ceil();
  const volume = () => dims.x * dims.y * dims.z;
  while (volume() > 120000 || Math.max(dims.x, dims.y, dims.z) > 2048) {
    cell *= 1.6;
    dims.copy(span).divideScalar(cell).ceil();
  }
  const grid = new Map<number, number[]>();
  const address = (p: THREE.Vector3) =>
    p.clone().sub(box.min).divideScalar(cell).floor().clampScalar(0, 2047).min(dims.clone().subScalar(1));
  const records = volume();
  const bytes: number[] = [];
  const colors: LampColor[] = [];
  for (const { line, elevation, bounds } of entries) {
    const { a, b, range, axis, intensity, color, barrier } = line;
    const start = records + bytes.length / 4;
    // Precompute direction and radiance. The two freed channels store
    // vertical clipping planes, including for cells shared by two storeys.
    const tangent = b.clone().sub(a).normalize();
    colors.push({ ref: line.ref, at: 4 * (start + 3), rgb: [color.r * intensity, color.g * intensity, color.b * intensity] });
    bytes.push(
      a.x,
      a.y + elevation,
      a.z,
      range,
      tangent.x,
      tangent.y,
      tangent.z,
      a.distanceTo(b),
      axis.x,
      axis.y,
      axis.z,
      bounds.min.y,
      color.r * intensity,
      color.g * intensity,
      color.b * intensity,
      bounds.max.y,
      barrier.x,
      barrier.y,
      barrier.z,
      barrier.w - elevation * barrier.y,
    );
    const lo = address(bounds.min),
      hi = address(bounds.max);
    const center = new THREE.Vector3();
    const segment = new THREE.Line3(a, b),
      near = new THREE.Vector3();
    for (let z = lo.z; z <= hi.z; z++)
      for (let y = lo.y; y <= hi.y; y++)
        for (let x = lo.x; x <= hi.x; x++) {
          center
            .set(x + 0.5, y + 0.5, z + 0.5)
            .multiplyScalar(cell)
            .add(box.min);
          center.y -= elevation;
          if (segment.closestPointToPoint(center, true, near).distanceTo(center) > range + 0.87 * cell) continue;
          const index = (z * dims.y + y) * dims.x + x;
          const ids = grid.get(index) ?? [];
          ids.push(start);
          grid.set(index, ids);
        }
  }
  // Store disjoint lists. A long row or a spiral staircase may contain many
  // strips in a cell. Pack four indices per texel and visit only its sources.
  const offsets = new Map<number, number>();
  for (const [index, list] of grid) {
    offsets.set(index, records + bytes.length / 4);
    for (const n of list) bytes.push(n);
    while (bytes.length % 4) bytes.push(0);
  }
  const rows = Math.ceil((records + bytes.length / 4) / WIDTH);
  if (rows > 4096) return;
  const data = new Float32Array(WIDTH * rows * 4);
  data.set(bytes, records * 4);
  for (const [index, list] of grid) {
    data[index * 4] = offsets.get(index)!;
    data[index * 4 + 1] = list.length;
  }
  const texture = new THREE.DataTexture(data, WIDTH, rows, THREE.RGBAFormat, THREE.FloatType);
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  const origin = new THREE.Vector4(box.min.x, box.min.y, box.min.z, 1 / cell);
  return { texture, dims, origin, colors };
}

/** Where the colour of a strip is stored, so that a light switch can turn it off. */
interface LampColor {
  readonly ref: string;
  readonly at: number;
  readonly rgb: readonly [number, number, number];
}

export class AccentField {
  private floors: readonly Floor[] = [];
  private colors: readonly LampColor[] = [];
  private levels = '';
  readonly uniforms = {
    ledOn: { value: false },
    ledCells: { value: null as THREE.DataTexture | null },
    ledDims: { value: new THREE.Vector3() },
    ledOrigin: { value: new THREE.Vector4() },
  };
  get active() {
    return !!this.uniforms.ledCells.value;
  }
  prepare(floors: readonly Floor[]) {
    if (floors.length === this.floors.length && floors.every((f, i) => this.floors[i] === f)) return;
    this.dispose();
    this.floors = floors;
    const built = packLines(floors);
    if (!built) return;
    this.colors = built.colors;
    this.levels = '';
    this.uniforms.ledCells.value = built.texture;
    this.uniforms.ledDims.value.copy(built.dims);
    this.uniforms.ledOrigin.value.copy(built.origin);
  }
  /** Turns single strips on and off (0 … 1). */
  setLevels(level: (ref: string) => number) {
    const texture = this.uniforms.ledCells.value;
    if (!texture) return;
    const shares = this.colors.map(({ ref }) => level(ref));
    const key = shares.every((share) => share === 1) ? '' : shares.join();
    if (key === this.levels) return;
    this.levels = key;
    const data = texture.image.data as Float32Array;
    this.colors.forEach(({ at, rgb }, i) => rgb.forEach((value, c) => (data[at + c] = value * shares[i]!)));
    texture.needsUpdate = true;
  }
  dispose() {
    this.colors = [];
    this.uniforms.ledCells.value?.dispose();
    this.uniforms.ledCells.value = null;
    this.floors = [];
  }
}

// Integrate a finite strip. The two endpoint factors keep the pool continuous
// across a run of cabinets, including the ends. A soft second lobe represents
// diffuse spill. Ranges, direction and back planes stay local to each fixture.
/** No cell of a real house holds nearly as many light strips. */
const MOST_STRIPS = 512;

export const ledCode = `
uniform bool ledOn;
uniform highp sampler2D ledCells;
uniform vec3 ledDims;
uniform vec4 ledOrigin;
vec4 ledRead(int i){
  return texelFetch(ledCells,ivec2(i%1024,i/1024),0);
}
vec3 ledFill(vec3 pos,vec3 norm){
  if(!ledOn)return vec3(0.);
  vec3 cell=floor((pos-ledOrigin.xyz)*ledOrigin.w);
  if(any(lessThan(cell,vec3(0.)))||any(greaterThanEqual(cell,ledDims)))return vec3(0.);
  vec2 addr=ledRead(int((cell.z*ledDims.y+cell.y)*ledDims.x+cell.x)).xy;
  vec3 lightSum=vec3(0.);
  vec4 batch=vec4(0.);
  // The upper limit only matters if the graphics card reads a broken value: an endless loop would hang it
  int count=min(int(addr.y),${MOST_STRIPS});
  for(int j=0;j<count;j++){
    if(j%4==0)batch=ledRead(int(addr.x)+j/4);
    int src=int(batch[j%4]+.5);
    vec4 a=ledRead(src);
    vec4 b=ledRead(src+1);
    vec4 axis=ledRead(src+2);
    vec4 rgb=ledRead(src+3);
    if(pos.y<axis.w || pos.y>rgb.w)continue;
    vec3 along=b.xyz;
    vec3 rel=pos-a.xyz;
    float t=dot(rel,along);
    vec3 closest=rel-along*clamp(t,0.,b.w);
    float d2=dot(closest,closest);
    if(d2>=a.w*a.w)continue;
    float side=dot(ledRead(src+4),vec4(pos,1.));
    if(side<-.01)continue;
    float beam=dot(closest,axis.xyz);
    if(beam<-.035)continue;
    float dist=sqrt(d2+.0009);
    float fade=smoothstep(-.01,.01,side)*smoothstep(-.035,.005,beam);
    float range=dist/a.w;
    float across2=max(0.,dot(rel,rel)-t*t)+.002;
    float right=b.w-t;
    float coverage=.5*(t*inversesqrt(t*t+across2)+right*inversesqrt(right*right+across2));
    float cone=.47+.53*max(0.,beam/dist);
    float falloff=(1.-smoothstep(.15,1.,range))/(1.+range*range*6.);
    float scatter=.27+.73*max(0.,-dot(norm,closest)/dist);
    lightSum+=rgb.rgb*(fade*falloff*coverage*cone*scatter);
  }
  return lightSum;
}
`;
export const applyLed = `
  vec3 ledWorld=cameraPosition-vViewPosition*mat3(viewMatrix);
  vec3 ledNormal=normal*mat3(viewMatrix);
  vec3 ledEnergy=ledFill(ledWorld,ledNormal);
  reflectedLight.indirectDiffuse+=ledEnergy*diffuseColor.rgb;
  reflectedLight.indirectSpecular+=ledEnergy*(.016+.042*(1.-roughnessFactor));
`;
