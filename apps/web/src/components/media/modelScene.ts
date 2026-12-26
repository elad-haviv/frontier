/**
 * A 3D model drawn on a canvas (stage 78), with three.js. This file is the only one that loads
 * three.js, and it is loaded only when a model is about to be shown (`ModelStage.tsx`).
 */
import {
  ACESFilmicToneMapping,
  AnimationMixer,
  Box3,
  CircleGeometry,
  DirectionalLight,
  type Material,
  Mesh,
  type Object3D,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  Spherical,
  Texture,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/** The side a still picture is drawn at, in pixels; the server cuts it to the model. */
const STILL = 960;
/** How long one animation takes to give way to the next, in seconds. */
const BLEND = 0.6;
const FIELD = 32;
/**
 * On a page the canvas is this many times as high as the model's place in the text, so a model
 * that fills its place is not cut off as it moves or is turned.
 */
const SPILL = 1.6;
const AROUND = new Vector3(0.66, 0.3, 0.74).normalize();

export interface ModelScene {
  /** The names of the model's animations, in the file's order. */
  clips: string[];
  pick: (clip: number) => void;
  play: (playing: boolean) => void;
  turn: (turning: boolean) => void;
  /** Turns the view by an angle to the side and up, in radians, and nearer or further by a factor. */
  nudge: (side: number, up: number, zoom?: number) => void;
  home: () => void;
  /** Stops drawing while the model is out of sight. */
  sleep: (asleep: boolean) => void;
  /** A picture of the model from the front, with nothing behind it. */
  still: () => Promise<Blob | null>;
  close: () => void;
}

/** "Armature|Walk" is "Walk": what comes first is the skeleton's name, put there by Blender. */
const clipName = (name: string, at: number) =>
  name.split("|").filter(Boolean).pop()?.trim() || `Animation ${at + 1}`;

/** Some of the model's points where they are now, for measuring how it looks from the front. */
function pointsOf(root: Object3D): Vector3[] {
  const points: Vector3[] = [];
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const count = o.geometry.getAttribute("position")?.count ?? 0;
    const step = Math.max(1, Math.ceil(count / 4000));
    for (let i = 0; i < count; i += step) {
      points.push(o.getVertexPosition(i, new Vector3()).applyMatrix4(o.matrixWorld));
    }
  });
  return points;
}

function free(root: Object3D): void {
  root.traverse((o) => {
    const mesh = o as Partial<Mesh>;
    mesh.geometry?.dispose();
    const materials: Material[] = mesh.material ? [mesh.material].flat() : [];
    for (const m of materials) {
      for (const value of Object.values(m)) if (value instanceof Texture) value.dispose();
      m.dispose();
    }
  });
}

export async function openModel(
  box: HTMLElement,
  bytes: ArrayBuffer,
  options: {
    /** Only turning, by a sideways drag; the page keeps its scrolling and zooming. */
    turnOnly: boolean;
    playing: boolean;
    onDraw?: () => void;
  },
): Promise<ModelScene> {
  // Read before anything is drawn, so a file that cannot be opened leaves nothing behind.
  const model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes, "");
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  const canvas = renderer.domElement;
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;

  // The same soft light for every model; lights that came in the file are left out.
  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const light = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  scene.environment = light.texture;
  scene.environmentIntensity = 0.7;
  const lamps: Object3D[] = [];
  model.scene.traverse((o) => {
    if ((o as { isLight?: boolean }).isLight) lamps.push(o);
    if (o instanceof Mesh) {
      // A moving model leaves the box it was measured in.
      o.frustumCulled = false;
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  for (const lamp of lamps) lamp.removeFromParent();
  scene.add(model.scene);

  const mixer = new AnimationMixer(model.scene);
  const actions = model.animations.map((clip) => mixer.clipAction(clip));
  let now = 0;
  let playing = options.playing;
  actions[0]?.play();
  mixer.update(0);

  // Measured as it stands in its first animation, so any model fills the view the same.
  model.scene.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(model.scene, true);
  if (bounds.isEmpty()) bounds.set(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
  const middle = bounds.getCenter(new Vector3());
  const radius = bounds.getSize(new Vector3()).length() / 2 || 1;
  const slope = Math.tan(((FIELD / 2) * Math.PI) / 180);

  // Each point as the front view has it: to the side, up, and towards the camera.
  const side = new Vector3(0, 1, 0).cross(AROUND).normalize();
  const up = AROUND.clone().cross(side);
  const seen = options.turnOnly
    ? pointsOf(model.scene).map((p) => {
        p.sub(middle);
        return [p.dot(side), p.dot(up), p.dot(AROUND)] as const;
      })
    : [];
  /** The model's edges in the front view from `far` away, as slopes from the line of sight. */
  const edges = (far: number) => {
    let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y, z] of seen) {
      const away = far - z;
      left = Math.min(left, x / away);
      right = Math.max(right, x / away);
      low = Math.min(low, y / away);
      high = Math.max(high, y / away);
    }
    return { left, right, low, high };
  };

  const sun = new DirectionalLight(0xffffff, 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 6;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = radius * 0.012;
  const above = new Vector3(1.2, 2.6, 1.5).multiplyScalar(radius);
  sun.position.copy(middle).add(above);
  sun.target.position.copy(middle);
  const reach = radius * 1.5;
  Object.assign(sun.shadow.camera, {
    left: -reach,
    right: reach,
    top: reach,
    bottom: -reach,
    near: radius * 0.01,
    far: radius * 8,
  });
  scene.add(sun, sun.target);
  const ground = new Mesh(
    new CircleGeometry(radius * 5, 48).rotateX(-Math.PI / 2),
    new ShadowMaterial({ opacity: 0.35 }),
  );
  ground.position.y = bounds.min.y;
  ground.receiveShadow = true;
  scene.add(ground);

  const camera = new PerspectiveCamera(FIELD, 1, radius / 50, radius * 50);
  // On a page the canvas lies over the text around it, so the model's place takes the pointer.
  const controls = new OrbitControls(camera, options.turnOnly ? box : canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.enableZoom = !options.turnOnly;
  controls.autoRotateSpeed = 1;
  // An up or down swipe still scrolls the page an entry's model stands on.
  if (options.turnOnly) box.style.touchAction = "pan-y pinch-zoom";

  let dirty = true;
  const distance = () =>
    (radius / Math.sin(((FIELD / 2) * Math.PI) / 180)) * Math.max(1, 0.85 / camera.aspect);
  /** On a page: just far enough that the model, seen from the front, fills its place. */
  const fill = (width: number, height: number): number => {
    const fits = (far: number) => {
      const e = edges(far);
      return (
        e.high - e.low <= (2 * slope) / SPILL &&
        e.right - e.left <= ((2 * slope) / SPILL) * (width / height)
      );
    };
    let near = radius;
    let far = radius * 40;
    for (let i = 0; i < 30; i++) {
      const half = (near + far) / 2;
      if (fits(half)) far = half;
      else near = half;
    }
    // The picture is moved, not the point it turns around: that stays in the model's middle.
    const e = edges(far);
    const pixels = (height * SPILL) / (2 * slope);
    camera.setViewOffset(
      width,
      height * SPILL,
      ((e.left + e.right) / 2) * pixels,
      (-(e.low + e.high) / 2) * pixels,
      width,
      height * SPILL,
    );
    return far;
  };
  const home = () => {
    const far =
      seen.length && box.clientHeight ? fill(box.clientWidth, box.clientHeight) : distance();
    controls.target.copy(middle);
    // The viewer's bar lies over the foot of the picture: the model stands a little above it.
    if (!options.turnOnly) controls.target.y -= radius * 0.12;
    camera.position.copy(controls.target).addScaledVector(AROUND, far);
    controls.minDistance = radius * 0.8;
    controls.maxDistance = far * 2.2;
    controls.update();
    dirty = true;
  };
  const fit = () => {
    const width = box.clientWidth;
    const height = box.clientHeight;
    if (!width || !height) return;
    const high = options.turnOnly ? height * SPILL : height;
    renderer.setSize(width, high);
    camera.aspect = width / high;
    camera.updateProjectionMatrix();
    dirty = true;
  };
  box.append(canvas);
  fit();
  home();
  const watch = new ResizeObserver(() => {
    fit();
    // A place of another size: the model fills it again, from the side it was turned to.
    if (seen.length && box.clientHeight) {
      const from = camera.position.clone().sub(controls.target).normalize();
      const far = fill(box.clientWidth, box.clientHeight);
      camera.position.copy(controls.target).addScaledVector(from, far);
    }
    // Drawn at once: resizing empties the canvas.
    renderer.render(scene, camera);
  });
  watch.observe(box);

  // On a page the light turns with the reader, so the shadow stays behind the model, off the text.
  const upright = new Vector3(0, 1, 0);
  const front = Math.atan2(AROUND.x, AROUND.z);
  const follow = () => {
    if (!options.turnOnly) return;
    const turned = controls.getAzimuthalAngle() - front;
    sun.position.copy(above).applyAxisAngle(upright, turned).add(middle);
  };

  let last: number | null = null;
  let drawn = false;
  const draw = (time: number) => {
    const step = last === null ? 0 : Math.min(0.05, (time - last) / 1000);
    last = time;
    const moving = playing && actions.length > 0;
    if (moving) mixer.update(step);
    const turned = controls.update(step);
    // A still model nobody turns costs nothing.
    if (!moving && !turned && !dirty) return;
    dirty = false;
    follow();
    renderer.render(scene, camera);
    if (!drawn) {
      drawn = true;
      options.onDraw?.();
    }
  };
  renderer.setAnimationLoop(draw);

  return {
    clips: model.animations.map((clip, i) => clipName(clip.name, i)),
    pick(clip) {
      const next = actions[clip];
      const before = actions[now];
      if (!next || !before || clip === now) return;
      next.reset().play();
      // Paused, the new animation is shown at once: nothing would carry a blend through.
      if (playing) next.crossFadeFrom(before, BLEND, false);
      else {
        before.stop();
        mixer.update(0);
      }
      now = clip;
      dirty = true;
    },
    play(value) {
      playing = value;
    },
    turn(value) {
      controls.autoRotate = value;
    },
    nudge(side, up, zoom = 1) {
      const from = camera.position.clone().sub(controls.target);
      const place = new Spherical().setFromVector3(from);
      place.theta += side;
      place.phi += up;
      place.radius = Math.min(
        controls.maxDistance,
        Math.max(controls.minDistance, place.radius * zoom),
      );
      place.makeSafe();
      camera.position.setFromSpherical(place).add(controls.target);
      controls.update();
      dirty = true;
    },
    home,
    sleep(asleep) {
      last = null;
      dirty = true;
      renderer.setAnimationLoop(asleep ? null : draw);
    },
    still() {
      const place = camera.position.clone();
      const target = controls.target.clone();
      const ratio = renderer.getPixelRatio();
      const { aspect } = camera;
      const view = camera.view ? { ...camera.view } : null;
      camera.clearViewOffset();
      renderer.setPixelRatio(1);
      renderer.setSize(STILL, STILL, false);
      camera.aspect = 1;
      camera.updateProjectionMatrix();
      camera.position
        .copy(middle)
        .addScaledVector(AROUND, radius / Math.sin(((FIELD / 2) * Math.PI) / 180));
      camera.lookAt(middle);
      renderer.render(scene, camera);
      // The picture is taken as it is asked for, before the canvas is put back.
      const picture = new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", 0.9),
      );
      renderer.setPixelRatio(ratio);
      camera.aspect = aspect;
      if (view) {
        const { fullWidth, fullHeight, offsetX, offsetY, width, height } = view;
        camera.setViewOffset(fullWidth, fullHeight, offsetX, offsetY, width, height);
      }
      camera.position.copy(place);
      controls.target.copy(target);
      camera.lookAt(target);
      fit();
      renderer.render(scene, camera);
      return picture;
    },
    close() {
      renderer.setAnimationLoop(null);
      watch.disconnect();
      controls.dispose();
      mixer.stopAllAction();
      free(scene);
      light.dispose();
      renderer.dispose();
      // Browsers allow only a few at a time: given back now, not when memory is next cleared.
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
