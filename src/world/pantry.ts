// The realistic pantry: a style sample. Scanned CC0 furniture and PBR materials
// from Poly Haven (see ATTRIBUTIONS.md), laid over the kitchen cell.
import {
  Box3,
  BoxGeometry,
  EquirectangularReflectionMapping,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PMREMGenerator,
  RepeatWrapping,
  SpotLight,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { OFFICE_D, type Rect } from './layout';

const BASE = `${import.meta.env.BASE_URL}assets/polyhaven/`;
const BACK = -OFFICE_D / 2;

export class Pantry {
  readonly root = new Group();
  private built: Promise<void> | null = null;
  ready = false;
  private width = 0;
  /** Parts that stretch with the cell: floor and back wall. */
  private floor: Mesh | null = null;
  private wall: Mesh | null = null;
  private corners: { item: Object3D; side: number; inset: number }[] = [];

  constructor(
    private renderer: WebGLRenderer,
    private onReady: () => void,
  ) {
    this.root.visible = false;
  }

  setRect(rect: Rect) {
    this.root.position.set(rect.x, 0, rect.z);
    this.width = rect.w;
    this.fit();
  }

  /** Show or hide; the files are only fetched the first time it is shown. */
  show(on: boolean) {
    this.root.visible = on;
    if (on) this.built ??= this.build().catch((e) => console.warn('[floor] pantry assets failed', e));
  }

  private fit() {
    if (!this.floor || !this.wall || !this.width) return;
    this.floor.scale.x = this.width - 0.1;
    this.wall.scale.x = this.width - 0.1;
    for (const c of this.corners) c.item.position.x = c.side * (this.width / 2 - c.inset);
  }

  private async build() {
    const textures = new TextureLoader();
    const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const tex = async (path: string, rx: number, ry: number, color = false) => {
      const t = await textures.loadAsync(BASE + path);
      t.wrapS = t.wrapT = RepeatWrapping;
      t.repeat.set(rx, ry);
      t.anisotropy = anisotropy;
      if (color) t.colorSpace = SRGBColorSpace;
      return t;
    };
    const surface = async (id: string, rx: number, ry: number) =>
      new MeshStandardMaterial({
        map: await tex(`${id}/color.jpg`, rx, ry, true),
        normalMap: await tex(`${id}/normal.jpg`, rx, ry),
        roughnessMap: await tex(`${id}/rough.jpg`, rx, ry),
      });

    // Reflections from a photo studio, for these materials only.
    const hdr = await new HDRLoader().loadAsync(BASE + 'studio_small_09.hdr');
    hdr.mapping = EquirectangularReflectionMapping;
    const pmrem = new PMREMGenerator(this.renderer);
    const env: Texture = pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose();
    pmrem.dispose();

    const gltf = new GLTFLoader();
    const model = async (id: string) => (await gltf.loadAsync(`${BASE}${id}/${id}.gltf`)).scene;
    const [stool, table, cart, cabinet, plant, lamp, wood, plaster] = await Promise.all([
      model('bar_chair_round_01'),
      model('round_wooden_table_01'),
      model('CoffeeCart_01'),
      model('modern_wooden_cabinet'),
      model('potted_plant_02'),
      model('hanging_industrial_lamp'),
      surface('wood_floor', 5, 3),
      surface('white_plaster_02', 5, 1),
    ]);

    // Stand a copy on the given spot, whatever its own origin is.
    const put = (source: Object3D, x: number, y: number, z: number, ry = 0, scale = 1) => {
      const item = source.clone();
      item.scale.setScalar(scale);
      item.rotation.y = ry;
      item.position.set(0, 0, 0);
      const holder = new Group();
      holder.add(item);
      item.position.y = -new Box3().setFromObject(item).min.y;
      holder.position.set(x, y, z);
      this.root.add(holder);
      return holder;
    };

    this.floor = new Mesh(new PlaneGeometry(1, OFFICE_D - 0.1).rotateX(-Math.PI / 2), wood);
    this.floor.position.y = 0.014;
    this.wall = new Mesh(new BoxGeometry(1, 1.05, 0.06), plaster);
    this.wall.position.set(0, 0.525, BACK + 0.13);
    this.root.add(this.floor, this.wall);

    // Coffee counter along the back wall.
    put(cabinet, -1.23, 0, BACK + 0.55);
    put(cabinet, 1.23, 0, BACK + 0.55);
    put(plant, 2.0, 0.68, BACK + 0.55, 0, 0.8);
    this.corners.push({ item: put(cart, 0, 0, BACK + 0.8), side: -1, inset: 1.9 });

    // Island: two cabinets back to back with a thicker wooden top.
    put(cabinet, -0.3, 0, -0.75);
    put(cabinet, -0.3, 0, -0.45, Math.PI);
    const top = new Mesh(new BoxGeometry(2.7, 0.07, 1.15), wood);
    top.position.set(-0.3, 0.72, -0.6);
    this.root.add(top);
    // Stools sit between the places where people stand.
    for (const x of [-1.65, 0.55]) put(stool, x, 0, 0.3);

    for (const side of [-1, 1]) {
      const at = put(table, 0, 0, 2.1, 0, 0.85);
      this.corners.push({ item: at, side, inset: 2.0 });
      for (const [dx, dz] of [[-0.85, 0], [0.85, 0], [0, 0.85]] as const) {
        // Chairs follow their table.
        const chair = put(stool, 0, 0, 2.1 + dz);
        this.corners.push({ item: chair, side, inset: 2.0 - side * dx });
      }
      this.corners.push({ item: put(plant, 0, 0, 3.4, side, 2.0), side, inset: 0.7 });
    }

    // Hanging lamps over the island, with one soft-shadowed warm light.
    for (const x of [-1.0, 0.4]) put(lamp, x, 1.95, -0.6);
    const light = new SpotLight('#ffd9a8', 28, 9, 1.05, 0.7, 1.8);
    light.position.set(-0.3, 3.3, 0.4);
    light.target.position.set(-0.3, 0, -0.9);
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.radius = 5;
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.02;
    this.root.add(light, light.target);

    this.root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.receiveShadow = true;
      o.castShadow = o !== this.floor && o !== this.wall;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m instanceof MeshStandardMaterial) {
          m.envMap = env;
          m.envMapIntensity = 0.45;
        }
      }
    });
    this.ready = true;
    this.fit();
    this.onReady();
  }
}

