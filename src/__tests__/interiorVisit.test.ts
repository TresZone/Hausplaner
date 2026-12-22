import { describe, expect, it } from 'vitest';
import { designItem } from '../catalog/design';
import { findCatalogItem } from '../catalog/catalog';
import { createPlacedObject } from '../catalog/placement';
import { createEmptyProject, createOpening, createWall } from '../model/factory';
import { bakeLight } from '../viewer3d/roomLight';
import { modelParts } from '../viewer3d/modelParts';
import { visitParts } from '../viewer3d/appliances';
import { SpecularWindows } from '../viewer3d/specularWindows';
import { InstancedMesh, MeshStandardMaterial } from 'three';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { fixedShadows, floorLamps } from '../viewer3d/lampChoice';

const polygon = [{x:0,y:0},{x:500,y:0},{x:500,y:400},{x:0,y:400}];
const wall = createWall(polygon[0]!, polygon[1]!);
const opening = createOpening('window', wall.id, 250, { width: 90, height: 130, sillHeight: 90 });
const room = { id:'room', name:'room', polygon };
const floor = { ...createEmptyProject().floors[0]!, rooms:[room], walls:[wall], openings:[opening] };

describe('Interior visit', () => {
  it('lets a tall cabinet interrupt the line of sight to the sky', () => {
    const cabinet = createPlacedObject(findCatalogItem('tall-oven'), {x:250,y:130});
    const clear = bakeLight(floor,64);
    const blocked = bakeLight({...floor,objects:[cabinet]},64);
    const index = 4*(32*64+32);
    expect(clear.diffuse).toHaveLength(7);
    expect(clear.diffuse[3]![index+3]).toBeGreaterThan(200);
    expect(blocked.diffuse[3]![index+3]).toBeLessThan(60);
    expect(clear.diffuse[3]![index]).toBeGreaterThan(0);
    expect(clear.diffuse[3]![index+1]).toBe(0);
  });

  it('keeps an elongated emitter distributed and caches its bounce across shadow budgets', () => {
    const lamp = createPlacedObject(findCatalogItem('led-cove'), {x:250,y:40});
    const f={...floor,objects:[lamp]};
    const field=bakeLight(f,64);
    expect(fixedShadows(floorLamps([f],false),{lamps:5,spots:4})).toHaveLength(0);
    expect(field.surface.filter((x,i)=>i%4===0 && x>1).length).toBeGreaterThan(15);
    const raised=bakeLight({...floor,objects:[{...lamp,elevation:lamp.elevation+10}]},64);
    // A shift of 10 cm in a 1.6 m channel is about 16 quantization steps.
    const at=4*(10*64+32);
    expect(field.surface[at]).toBeGreaterThan(0);
    expect(Math.abs(field.surface[at+3]!-raised.surface[at+3]!-16)).toBeLessThanOrEqual(1);
    expect(bakeLight(f,64,[lamp.id]).diffuse).toBe(field.diffuse);
  });

  it('clears reflections when the project has no windows', () => {
    const windows=new SpecularWindows();
    windows.prepare([floor]);
    expect(windows.uniforms.hpCount.value).toBe(1);
    expect(windows.uniforms.hpLights.value[0]!.x).toBeCloseTo(2.5);
    windows.prepare([{...floor,openings:[]}]);
    expect(windows.uniforms.hpCount.value).toBe(0);
  });

  it('keeps cloth lamps independent of the bulb and the order of the fixtures', () => {
    for(const ids of [['floor-lamp','ceiling-lamp'],['ceiling-lamp','floor-lamp']]){
      const lib = new FurnitureLibrary();
      lib.configure({ mode:'realistic',finishSize:512,textureSize:256,detailed:true });
      lib.setGlow(4.65);
      const objects=ids.map((id,i)=>createPlacedObject(findCatalogItem(id),{x:80+i*140,y:200}));
      const group=lib.build(objects,new Set());
      const lamps=group.children.filter((mesh):mesh is InstancedMesh =>
        mesh instanceof InstancedMesh && mesh.material instanceof MeshStandardMaterial && mesh.material.userData.glow);
      const drum=lamps.find(m=>m.name.includes('floor-lamp') && m.geometry.getAttribute('color')?.count>1200);
      const ceiling=lamps.find(m=>m.name.includes('ceiling-lamp'));
      const cloth=drum?.material as MeshStandardMaterial;
      expect(cloth.emissive.r).toBeCloseTo(.31);
      expect((ceiling?.material as MeshStandardMaterial).emissive.r).toBeCloseTo(.39);
      expect(cloth.emissiveIntensity).toBeCloseTo(4.65);
      lib.setGlow(0);
      expect(cloth.emissiveIntensity).toBe(0);
      lib.dispose();
    }
  });

  it('uses an indexed front with more than a single flat face per rib', () => {
    const item=designItem(findCatalogItem('kitchen-island'),{style:'atelier'});
    const fronts=modelParts(item,visitParts(item),true).filter(p=>p.mesh);
    expect(fronts).toHaveLength(5);
    for(const part of fronts){
      const geometry=part.mesh!();
      geometry.computeBoundingBox();
      const bounds=geometry.boundingBox!;
      expect(bounds.max.z-bounds.min.z).toBeGreaterThan(.005);
      expect(geometry.index!.count).toBeGreaterThan(200);
      geometry.dispose();
    }
  });
});
