'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Color, Object3D, PlaneGeometry, RingGeometry } from 'three';
import { buildableCells, createIsland, isBuildable, PLATEAU_HEIGHT } from '@/lib/island/terrain';
import { cellKey } from '@/lib/island/placement';
import { houseModel, itemModel, vaultModel } from './geometry';
import { clock, getMaterials, night, waterMaterial } from './materials';
import { foamGeometry, terrainGeometry } from './terrain-mesh';
import { Living, partying } from './living';
import { saveQuality, useIslandStore } from './store';

// Scène 3D de l'île (section 7) : caméra orthographique isométrique, terrain procédural, eau
// animée, maison au niveau atteint, coffre-fort, éléments posés (dessinés par lots), placement.
// Chargée sans rendu serveur (next/dynamic, ssr: false).

/**
 * @typedef {{ id: string, kind: string, x: number, z: number, rotation: number }} SceneItem
 * @typedef {{
 *   seed: number,
 *   bigCount: number,
 *   house: { level: string, extraFloors: number },
 *   hasVault: boolean,
 *   items: SceneItem[],
 *   roaming: { id: string, kind: string }[],
 * }} SceneIsland
 */

const ELEVATION = Math.atan(1 / Math.SQRT2); // 35,26° : vue isométrique
const CAMERA_DISTANCE = 80;
const TAP_TOLERANCE = 8;
const QUARTER = Math.PI / 2;
const dummy = new Object3D();

/** @param {number} value @param {number} min @param {number} max */
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Glisser pour se déplacer, pincer (ou la molette) pour zoomer ; rotation par quarts de tour.
 *
 * @param {{ radius: number, height: number }} props
 */
function CameraRig({ radius, height }) {
  const element = useThree((state) => state.gl.domElement);
  const size = useThree((state) => state.size);
  const azimuth = useRef(Math.PI / 4);
  const view = useRef({ x: 0, z: 0, zoom: 0 });

  const fit = useMemo(() => {
    const span = 2 * radius * 1.2 + 3;
    const vertical = span * Math.sin(ELEVATION) + height * Math.cos(ELEVATION) + 3;
    return Math.min(size.width / span, size.height / vertical);
  }, [radius, height, size.width, size.height]);
  const limits = useMemo(() => ({ min: fit * 0.7, max: Math.max(fit * 4, 140) }), [fit]);

  useEffect(() => {
    const { zoom } = useIslandStore.getState();
    if (!zoom) useIslandStore.getState().moveCamera({ x: 0, z: 0 }, fit);
  }, [fit]);

  useEffect(() => {
    /** @type {Map<number, { x: number, y: number }>} */
    const pointers = new Map();
    let pinch = 0;

    /** @param {number} dx @param {number} dy */
    const pan = (dx, dy) => {
      const state = useIslandStore.getState();
      const az = azimuth.current;
      const zoom = state.zoom || fit;
      const along = dy / (zoom * Math.sin(ELEVATION));
      let x = state.target.x - (Math.cos(az) * dx) / zoom - Math.sin(az) * along;
      let z = state.target.z + (Math.sin(az) * dx) / zoom - Math.cos(az) * along;
      const distance = Math.hypot(x, z);
      const max = radius + 2;
      if (distance > max) {
        x = (x / distance) * max;
        z = (z / distance) * max;
      }
      state.moveCamera({ x, z });
    };
    /** @param {number} factor */
    const zoomBy = (factor) => {
      const state = useIslandStore.getState();
      state.moveCamera(state.target, clamp((state.zoom || fit) * factor, limits.min, limits.max));
    };
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };

    /** @param {PointerEvent} event */
    const down = (event) => {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2) pinch = spread();
    };
    /** @param {PointerEvent} event */
    const move = (event) => {
      const previous = pointers.get(event.pointerId);
      if (!previous) return;
      const current = { x: event.clientX, y: event.clientY };
      pointers.set(event.pointerId, current);
      if (pointers.size === 1) pan(current.x - previous.x, current.y - previous.y);
      else if (pointers.size === 2) {
        const next = spread();
        if (pinch > 0) zoomBy(next / pinch);
        pinch = next;
      }
    };
    /** @param {PointerEvent} event */
    const up = (event) => {
      pointers.delete(event.pointerId);
      pinch = 0;
    };
    /** @param {WheelEvent} event */
    const wheel = (event) => {
      event.preventDefault();
      zoomBy(Math.exp(-event.deltaY * 0.0015));
    };
    element.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      element.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      element.removeEventListener('wheel', wheel);
    };
  }, [element, fit, limits, radius]);

  useFrame(({ camera }, delta) => {
    const state = useIslandStore.getState();
    const ease = Math.min(1, delta * 9);
    azimuth.current += (Math.PI / 4 + state.turns * QUARTER - azimuth.current) * ease;
    const current = view.current;
    current.x += (state.target.x - current.x) * ease;
    current.z += (state.target.z - current.z) * ease;
    current.zoom += ((state.zoom || fit) - current.zoom) * ease;
    const az = azimuth.current;
    const lift = 0.6 + Math.min(height, 6) * 0.15;
    camera.position.set(
      current.x + Math.sin(az) * Math.cos(ELEVATION) * CAMERA_DISTANCE,
      lift + Math.sin(ELEVATION) * CAMERA_DISTANCE,
      current.z + Math.cos(az) * Math.cos(ELEVATION) * CAMERA_DISTANCE,
    );
    camera.lookAt(current.x, lift, current.z);
    if (Math.abs(camera.zoom - current.zoom) > 0.001) {
      camera.zoom = current.zoom;
      camera.updateProjectionMatrix();
    }
  });
  return null;
}

const DAY_SKY = new Color('#8fd3ee');
const DUSK_SKY = new Color('#f2a879');
// Nuit claire : un soir bleu, jamais sombre, pour que l'île reste bien lisible.
const NIGHT_SKY = new Color('#3a5f99');
const DAY_LIGHT = new Color('#fff4e3');
const DUSK_LIGHT = new Color('#ffb36b');
const MOON_LIGHT = new Color('#dde6ff');
const DAY_AMBIENT = new Color('#bfe6ff');
const NIGHT_AMBIENT = new Color('#bccbf2');

/** @param {number} edge0 @param {number} edge1 @param {number} value */
function smoothstep(edge0, edge1, value) {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Soleil, lune et ciel selon l'heure du téléphone (cycle jour et nuit).
 *
 * @param {{ radius: number, shadows: boolean, mapSize: number }} props
 */
function DayNight({ radius, shadows, mapSize }) {
  const sun = useRef(/** @type {import('three').DirectionalLight | null} */ (null));
  const hemisphere = useRef(/** @type {import('three').HemisphereLight | null} */ (null));
  const sky = useRef(/** @type {import('three').Color | null} */ (null));
  const elapsed = useRef(10);

  useLayoutEffect(() => {
    const light = sun.current;
    if (!light) return;
    const extent = radius + 4;
    Object.assign(light.shadow.camera, {
      left: -extent,
      right: extent,
      top: extent,
      bottom: -extent,
      near: 1,
      far: 120,
    });
    light.shadow.camera.updateProjectionMatrix();
    light.shadow.mapSize.set(mapSize, mapSize);
    light.shadow.bias = -0.0006;
    light.shadow.normalBias = 0.02;
  }, [radius, mapSize]);

  useFrame((_, delta) => {
    elapsed.current += delta;
    if (elapsed.current < 1) return;
    elapsed.current = 0;
    const now = new Date();
    const hour = now.getHours() + now.getMinutes() / 60;
    const angle = ((hour - 6) / 12) * Math.PI;
    const height = Math.sin(angle);
    const day = smoothstep(-0.12, 0.3, height);
    const dusk = day > 0 && day < 1 ? 1 - Math.abs(day - 0.5) * 2 : 0;
    night.value = 1 - day;

    sky.current
      ?.copy(NIGHT_SKY)
      .lerp(DAY_SKY, day)
      .lerp(DUSK_SKY, dusk * 0.55);
    const light = sun.current;
    if (light) {
      // Le jour, le soleil ; la nuit, la lune de l'autre côté (ombres toujours présentes).
      const direction = height > -0.05 ? 1 : -1;
      light.position.set(
        Math.cos(angle) * 30 * direction,
        Math.max(Math.abs(height), 0.35) * 40,
        18 + 8 * Math.sin(angle * 0.5),
      );
      light.color.copy(direction > 0 ? DUSK_LIGHT : MOON_LIGHT).lerp(DAY_LIGHT, direction > 0 ? day : 0);
      // La nuit reste claire : lune forte et presque blanche, aussi lumineuse qu'un soir.
      light.intensity = direction > 0 ? 1.4 + 1.4 * day : 2;
    }
    if (hemisphere.current) {
      hemisphere.current.intensity = 1.2;
      hemisphere.current.color.copy(NIGHT_AMBIENT).lerp(DAY_AMBIENT, day);
    }
    const materials = getMaterials();
    materials.glow.emissiveIntensity = night.value * 1.6;
    materials.foam.uniforms.uStrength.value = 1 - night.value * 0.3;
  });

  return (
    <>
      <color ref={sky} attach="background" args={['#8fd3ee']} />
      <hemisphereLight ref={hemisphere} args={['#bfe6ff', '#7a6a4f', 1]} />
      <directionalLight ref={sun} castShadow={shadows} position={[20, 30, 18]} intensity={2.4} />
    </>
  );
}

/**
 * Mer : fond, eau animée et écume le long du rivage.
 *
 * @param {{ island: import('@/lib/island/terrain').Island, high: boolean }} props
 */
function Sea({ island, high }) {
  const size = Math.ceil(island.radius * 2 + 220);
  const water = useMemo(() => waterMaterial(high), [high]);
  const waterGeometry = useMemo(() => new PlaneGeometry(size, size, high ? 160 : 1, high ? 160 : 1), [size, high]);
  const seabed = useMemo(() => new PlaneGeometry(size, size), [size]);
  const foam = useMemo(() => foamGeometry(island, { segments: high ? 192 : 96 }), [island, high]);
  const materials = getMaterials();
  useEffect(
    () => () => {
      water.dispose();
      waterGeometry.dispose();
      seabed.dispose();
      foam.dispose();
    },
    [water, waterGeometry, seabed, foam],
  );
  useFrame((_, delta) => {
    clock.value += delta;
  });
  return (
    <>
      <mesh geometry={seabed} material={materials.seabed} rotation-x={-QUARTER} position-y={-0.98} />
      <mesh geometry={waterGeometry} material={water} rotation-x={-QUARTER} renderOrder={1} />
      <mesh geometry={foam} material={materials.foam} position-y={0.04} renderOrder={2} />
    </>
  );
}

/**
 * Terrain : un appui choisit une case pendant un placement, sinon ferme les panneaux.
 *
 * @param {{ island: import('@/lib/island/terrain').Island, high: boolean }} props
 */
function Terrain({ island, high }) {
  const geometry = useMemo(() => terrainGeometry(island, { segments: high ? 144 : 84 }), [island, high]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh
      geometry={geometry}
      material={getMaterials().terrain}
      receiveShadow
      onClick={(event) => {
        if (event.delta > TAP_TOLERANCE) return;
        const state = useIslandStore.getState();
        if (!state.placing) {
          state.select(null);
          return;
        }
        const x = Math.round(event.point.x);
        const z = Math.round(event.point.z);
        if (isBuildable(island, x, z)) state.chooseCell({ x, z });
      }}
    />
  );
}

/**
 * @param {{ parts: import('./geometry').ModelParts, material?: import('three').Material, onClick?: () => void } & Record<string, unknown>} props
 */
function Model({ parts, material, onClick, ...props }) {
  const materials = getMaterials();
  return (
    <group
      {...props}
      onClick={(event) => {
        if (!onClick || event.delta > TAP_TOLERANCE || useIslandStore.getState().placing) return;
        event.stopPropagation();
        onClick();
      }}
    >
      <mesh geometry={parts.base} material={material ?? materials.base} castShadow receiveShadow />
      {parts.glow ? <mesh geometry={parts.glow} material={material ?? materials.glow} /> : null}
      {parts.water ? <mesh geometry={parts.water} material={material ?? materials.pool} /> : null}
    </group>
  );
}

/** @param {{ parts: import('./geometry').ModelParts }} props */
function House({ parts }) {
  return (
    <Model
      parts={parts}
      position={[0, PLATEAU_HEIGHT, 0]}
      onClick={() => useIslandStore.getState().openPanel('house')}
    />
  );
}

function Vault() {
  const parts = useMemo(() => vaultModel(), []);
  const group = useRef(/** @type {import('three').Group | null} */ (null));
  useFrame(() => {
    if (group.current) group.current.position.y = PLATEAU_HEIGHT + 0.03 + Math.sin(clock.value * 2) * 0.02;
  });
  return (
    <group ref={group} position={[2, PLATEAU_HEIGHT, 0]} rotation-y={-Math.PI / 5}>
      <Model
        parts={parts}
        material={getMaterials().gold}
        onClick={() => useIslandStore.getState().openPanel('vault')}
      />
    </group>
  );
}

/** Capacité des lots : puissance de deux, pour ne pas recréer le lot à chaque élément. @param {number} count */
const capacity = (count) => 2 ** Math.ceil(Math.log2(Math.max(4, count)));

/**
 * Tous les exemplaires d'une sorte d'élément, dessinés en un seul appel par partie.
 *
 * @param {{ kind: string, items: SceneItem[] }} props
 */
function ItemBatch({ kind, items }) {
  const model = itemModel(kind);
  const materials = getMaterials();
  const parts = /** @type {[keyof import('./geometry').ModelParts, import('three').Material][]} */ ([
    ['base', materials.base],
    ['glow', materials.glow],
    ['water', materials.pool],
  ]).filter(([part]) => model[part]);
  const refs = useRef(/** @type {(import('three').InstancedMesh | null)[]} */ ([]));
  const size = capacity(items.length);

  useLayoutEffect(() => {
    for (const mesh of refs.current) {
      if (!mesh) continue;
      items.forEach((item, index) => {
        dummy.position.set(item.x, PLATEAU_HEIGHT, item.z);
        dummy.rotation.set(0, item.rotation * QUARTER, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
      });
      mesh.count = items.length;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }, [items, size]);

  return parts.map(([part, material], index) => (
    <instancedMesh
      key={`${part}-${size}`}
      ref={(mesh) => {
        refs.current[index] = mesh;
      }}
      args={[model[part], material, size]}
      castShadow={part === 'base'}
      receiveShadow={part === 'base'}
      onClick={(event) => {
        if (event.delta > TAP_TOLERANCE || useIslandStore.getState().placing) return;
        const item = event.instanceId === undefined ? null : items[event.instanceId];
        if (!item) return;
        event.stopPropagation();
        useIslandStore.getState().select(item.id);
      }}
    />
  ));
}

/** @param {{ items: SceneItem[] }} props */
function Items({ items }) {
  const placing = useIslandStore((state) => state.placing);
  const movingId = placing?.mode === 'move' ? placing.itemId : null;
  const groups = useMemo(() => {
    /** @type {Map<string, SceneItem[]>} */
    const byKind = new Map();
    for (const item of items) {
      // Le manguier bouge (feuillage, mangues) : dessiné à part, avec les objets vivants.
      if (item.id === movingId || item.kind === 'mango') continue;
      byKind.set(item.kind, [...(byKind.get(item.kind) ?? []), item]);
    }
    return [...byKind.entries()];
  }, [items, movingId]);
  return groups.map(([kind, list]) => <ItemBatch key={kind} kind={kind} items={list} />);
}

/** @param {{ items: SceneItem[] }} props */
function Selection({ items }) {
  const selectedId = useIslandStore((state) => state.selectedId);
  const geometry = useMemo(() => new RingGeometry(0.4, 0.5, 32), []);
  const item = items.find((candidate) => candidate.id === selectedId);
  if (!item) return null;
  return (
    <mesh
      geometry={geometry}
      material={getMaterials().ring}
      rotation-x={-QUARTER}
      position={[item.x, PLATEAU_HEIGHT + 0.02, item.z]}
    />
  );
}

/**
 * Pendant un placement : cases libres en surbrillance, case choisie, élément en aperçu.
 *
 * @param {{ island: import('@/lib/island/terrain').Island, items: SceneItem[] }} props
 */
function Placement({ island, items }) {
  const placing = useIslandStore((state) => state.placing);
  const cell = useIslandStore((state) => state.cell);
  const rotation = useIslandStore((state) => state.rotation);
  const tile = useMemo(() => new PlaneGeometry(0.86, 0.86).rotateX(-QUARTER), []);
  const cells = useRef(/** @type {import('three').InstancedMesh | null} */ (null));
  const ghost = useRef(/** @type {import('three').Group | null} */ (null));
  const movingId = placing?.mode === 'move' ? placing.itemId : null;
  const free = useMemo(() => {
    if (!placing) return [];
    const occupied = new Set(items.filter((item) => item.id !== movingId).map((item) => cellKey(item.x, item.z)));
    return buildableCells(island).filter(({ x, z }) => !occupied.has(cellKey(x, z)));
  }, [placing, island, items, movingId]);

  useLayoutEffect(() => {
    const mesh = cells.current;
    if (!mesh) return;
    free.forEach(({ x, z }, index) => {
      dummy.position.set(x, PLATEAU_HEIGHT + 0.012, z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.count = free.length;
    mesh.instanceMatrix.needsUpdate = true;
  }, [free]);

  useFrame(() => {
    if (ghost.current) ghost.current.position.y = PLATEAU_HEIGHT + 0.08 + Math.sin(clock.value * 4) * 0.04;
  });

  if (!placing) return null;
  const materials = getMaterials();
  return (
    <>
      {free.length ? (
        <instancedMesh key={capacity(free.length)} ref={cells} args={[tile, materials.cells, capacity(free.length)]} />
      ) : null}
      {cell ? (
        <>
          <mesh geometry={tile} material={materials.chosen} position={[cell.x, PLATEAU_HEIGHT + 0.02, cell.z]} />
          <group ref={ghost} position={[cell.x, PLATEAU_HEIGHT + 0.08, cell.z]} rotation-y={rotation * QUARTER}>
            <Model parts={itemModel(placing.kind)} material={materials.ghost} />
          </group>
        </>
      ) : null}
    </>
  );
}

/**
 * Objets vivants (section 5.3) ; celui qu'on déplace n'est dessiné qu'en aperçu.
 *
 * @param {{ island: import('@/lib/island/terrain').Island, items: SceneItem[], roaming: { id: string, kind: string }[], roofHeight: number }} props
 */
function SceneLiving({ island, items, roaming, roofHeight }) {
  const placing = useIslandStore((state) => state.placing);
  const movingId = placing?.mode === 'move' ? placing.itemId : null;
  return <Living island={island} items={items} roaming={roaming} roofHeight={roofHeight} movingId={movingId} />;
}

/**
 * Qualité haute trop lourde pour ce téléphone (moins de 24 images/s) : passage en légère.
 */
function FrameWatch() {
  const samples = useRef({ warmup: 0, time: 0, frames: 0, checked: false });
  useFrame((_, delta) => {
    const sample = samples.current;
    if (sample.checked) return;
    // Pendant la pluie de pièces, la mesure reprend de zéro ensuite.
    if (useIslandStore.getState().partyPending || partying()) {
      Object.assign(sample, { warmup: 0, time: 0, frames: 0 });
      return;
    }
    // Les premières images (compilation des shaders) ne comptent pas.
    if (sample.warmup < 1.5) {
      sample.warmup += delta;
      return;
    }
    sample.time += delta;
    sample.frames += 1;
    if (sample.time < 4) return;
    sample.checked = true;
    if (sample.frames / sample.time < 24) {
      saveQuality('light');
      useIslandStore.getState().setQuality('light');
    }
  });
  return null;
}

/**
 * @param {{ island: SceneIsland }} props
 */
export default function IslandScene({ island }) {
  const quality = useIslandStore((state) => state.quality);
  if (!quality) return null;
  return <SceneCanvas island={island} quality={quality} />;
}

/**
 * @param {{ island: SceneIsland, quality: import('./store').Quality }} props
 */
function SceneCanvas({ island, quality }) {
  const high = quality === 'high';
  const shape = useMemo(() => createIsland(island.seed, island.bigCount), [island.seed, island.bigCount]);
  const { level, extraFloors } = island.house;
  const house = useMemo(() => houseModel(level, extraFloors), [level, extraFloors]);
  useEffect(
    () => () => {
      for (const geometry of [house.base, house.glow, house.water]) geometry?.dispose();
    },
    [house],
  );

  return (
    <Canvas
      key={quality}
      orthographic
      shadows={high ? 'percentage' : 'basic'}
      dpr={high ? [1, 2] : 1}
      gl={{ antialias: high, powerPreference: 'high-performance' }}
      camera={{ position: [40, 40, 40], zoom: 30, near: 0.1, far: 400 }}
      style={{ touchAction: 'none' }}
      onPointerMissed={() => {
        if (!useIslandStore.getState().placing) useIslandStore.getState().select(null);
      }}
    >
      <CameraRig radius={shape.radius} height={house.height} />
      <DayNight radius={shape.radius} shadows mapSize={high ? 2048 : 1024} />
      <Sea island={shape} high={high} />
      <Terrain island={shape} high={high} />
      <House parts={house} />
      {island.hasVault ? <Vault /> : null}
      <Items items={island.items} />
      <SceneLiving island={shape} items={island.items} roaming={island.roaming} roofHeight={house.height} />
      <Selection items={island.items} />
      <Placement island={shape} items={island.items} />
      {high ? <FrameWatch /> : null}
    </Canvas>
  );
}
