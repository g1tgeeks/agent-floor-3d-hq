// Scanned CC0 furniture and PBR surfaces from Poly Haven (see ATTRIBUTIONS.md)
// for the whole floor. Loaded once before the world is built; if a file fails,
// every caller falls back to the plain cartoon look.
import {
  Color,
  EquirectangularReflectionMapping,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PMREMGenerator,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  type BufferGeometry,
  type Material,
  type Matrix4,
  type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

const BASE = `${import.meta.env.BASE_URL}assets/polyhaven/`;

const SURFACES = {
  wood_floor: 1,
  oak_veneer_01: 1,
  white_plaster_02: 1,
  dirty_carpet: 1,
  denim_fabric: 2,
  concrete_floor_02: 1,
  leafy_grass: 2,
  metal_plate: 2,
} as const;

const MODELS = [
  'wooden_bookshelf_worn',
  'drawer_cabinet',
  'modern_arm_chair_01',
  'sofa_02',
  'modern_coffee_table_01',
  'potted_plant_02',
  'potted_plant_04',
] as const;

export type SurfaceId = keyof typeof SURFACES;
export type ModelId = (typeof MODELS)[number];

interface Surface {
  map: Texture;
  normalMap: Texture;
  roughnessMap: Texture;
}
interface Part {
  geometry: BufferGeometry;
  material: Material;
  matrix: Matrix4;
}

const surfaces = new Map<SurfaceId, Surface>();
const models = new Map<ModelId, Part[]>();

export async function loadRealism() {
  const textures = new TextureLoader();
  const gltf = new GLTFLoader();
  await Promise.allSettled([
    ...(Object.keys(SURFACES) as SurfaceId[]).map(async (id) => {
      const load = async (name: string) => {
        const t = await textures.loadAsync(`${BASE}${id}/${name}.jpg`);
        t.wrapS = t.wrapT = RepeatWrapping;
        t.repeat.setScalar(SURFACES[id]);
        t.anisotropy = 8;
        if (name === 'color') t.colorSpace = SRGBColorSpace;
        return t;
      };
      const [map, normalMap, roughnessMap] = await Promise.all([load('color'), load('normal'), load('rough')]);
      surfaces.set(id, { map, normalMap, roughnessMap });
    }),
    ...MODELS.map(async (id) => {
      const scene: Object3D = (await gltf.loadAsync(`${BASE}${id}/${id}.gltf`)).scene;
      scene.updateMatrixWorld(true);
      const parts: Part[] = [];
      scene.traverse((o) => {
        if (o instanceof Mesh) parts.push({ geometry: o.geometry, material: o.material as Material, matrix: o.matrixWorld.clone() });
      });
      models.set(id, parts);
    }),
  ]);
}

/** The pieces of a loaded model, or null if it is not available. */
export const modelParts = (id: ModelId) => models.get(id) ?? null;

/** Lay a scanned surface onto an existing material. `color: false` keeps its own colour map. */
export function dress(m: MeshStandardMaterial, id: SurfaceId, opts: { color?: boolean; metalness?: number; bump?: number } = {}) {
  const s = surfaces.get(id);
  if (!s) return false;
  if (opts.color !== false) m.map = s.map;
  m.normalMap = s.normalMap;
  m.normalScale.setScalar(opts.bump ?? 1);
  m.roughnessMap = s.roughnessMap;
  m.roughness = 1;
  m.metalness = opts.metalness ?? m.metalness;
  m.needsUpdate = true;
  return true;
}

const made = new Map<string, MeshStandardMaterial>();

/** A shared textured material tinted with `color`, or null if the surface is missing. */
export function surfaceMat(id: SurfaceId, color = '#ffffff', opts: Parameters<typeof dress>[2] = {}) {
  const key = `${id}|${color}|${opts.color ?? true}`;
  let m = made.get(key);
  if (!m) {
    m = new MeshStandardMaterial({ color: new Color(color) });
    if (!dress(m, id, opts)) return null;
    made.set(key, m);
  }
  return m;
}

/** Studio-photo reflections and soft fill light for the whole scene. */
export async function loadEnvironment(renderer: WebGLRenderer) {
  const hdr = await new HDRLoader().loadAsync(BASE + 'studio_small_09.hdr');
  hdr.mapping = EquirectangularReflectionMapping;
  const pmrem = new PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(hdr).texture;
  hdr.dispose();
  pmrem.dispose();
  return env;
}
