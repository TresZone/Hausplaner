import type * as THREE from 'three';
import type { Part } from '../catalog/types';
import type { ModelPart } from './seating';
import { cabinetModel } from './cabinets';
import { diningChair } from './diningChairs';
import { diningTable } from './diningTables';
import { greenery } from './crowns';
import { fixture } from './fixtures';
import { gardenGear } from './gardenGear';
import { gardenHouse } from './gardenHouses';
import { household } from './household';
import { outside } from './outside';
import { service } from './services';
import { staircase } from './staircases';
import { vehicle } from './vehicles';

/**
 * Whole models that replace the simple catalog parts in the realistic visit. The catalog parts stay as they are:
 * they draw the plan symbol, the planning view and the collisions. `paintedBody`: the design chooses a surface for the body.
 */
export function renewed(id: string, parts: readonly Part[], fine: boolean, mirrored: boolean, paintedBody = false): ModelPart[] | undefined {
  // Built from the steps of the item itself, which are mirrored already
  const stair = staircase(id, parts, fine, paintedBody);
  if (stair) return stair;
  // Parts of a mirrored corner unit lie on the other side already: back to the standard side first
  const cabinet = cabinetModel(id, mirrored ? parts.map(mirror) : parts, fine);
  const model = cabinet ?? diningChair(id, parts, fine) ?? diningTable(id, parts, fine) ?? vehicle(id, fine) ?? service(id, parts, fine) ?? greenery(id, parts, fine)
    ?? gardenGear(id, parts, fine) ?? gardenHouse(id, parts, fine)
    ?? household(id, parts, fine) ?? outside(id, parts, fine) ?? fixture(id, parts, fine);
  return model && mirrored ? model.map(mirror) : model;
}

/** Models are written for the standard side: a mirrored object turns every part and every mesh around. */
function mirror(part: ModelPart): ModelPart {
  const { mesh } = part;
  return {
    ...part,
    x: -part.x,
    ...(part.rotation ? { rotation: -part.rotation } : {}),
    ...(part.corners ? { corners: part.corners.map((corner) => ({ ...corner, x: -corner.x })).reverse() } : {}),
    ...(mesh ? { mesh: () => mirrorMesh(mesh()) } : {}),
  };
}

function mirrorMesh(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const { index } = g;
  g.scale(-1, 1, 1);
  if (index) for (let i = 0; i < index.count; i += 3) {
    const second = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, second);
  }
  g.computeVertexNormals();
  return g;
}
