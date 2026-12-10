'use client';

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, CanvasTexture, Color, Matrix4, Vector3 } from 'three';
import { buildableCells, PLATEAU_HEIGHT, seededRandom } from '@/lib/island/terrain';
import { clock, getMaterials, night } from './materials';
import {
  birdParts,
  coinGeometry,
  dogParts,
  MANGO_TRUNK_TOP,
  mangoCanopy,
  mangoFruit,
  mangoTrunk,
  sailboatParts,
} from './living-models';
import { useIslandStore } from './store';

// Objets vivants de la boutique (section 5.3). Chaque objet animé suit une petite machine à
// états avec des durées tirées au hasard, pour ne jamais répéter une boucle visible. Ils
// interagissent avec l'île (le chien cherche l'ombre des arbres, les oiseaux se posent sur les
// arbres ou sur le toit, le voilier suit la côte actuelle), suivent l'heure du téléphone (chien
// qui dort la nuit, feux d'artifice le soir) et font la fête après un dépôt réussi.
// État d'animation dans des refs, lu et écrit dans useFrame : jamais de rendu React par image.

/** @typedef {import('./scene').SceneItem} SceneItem */
/** @typedef {import('@/lib/island/terrain').Island} Island */

const QUARTER = Math.PI / 2;
const GRAVITY = 9.8;
const PARTY_SECONDS = 6;
/** Arbres où le chien cherche l'ombre et où les oiseaux se posent (hauteur de la cime). */
const TREE_TOPS = /** @type {Record<string, number>} */ ({ palm: 1.22, tree: 1.08, mango: 1.25 });

/** @param {number} min @param {number} max */
const between = (min, max) => min + Math.random() * (max - min);

/** Fête en cours (quelques secondes après un dépôt réussi) ? */
export function partying() {
  const { partyAt } = useIslandStore.getState();
  return partyAt > 0 && (Date.now() - partyAt) / 1000 < PARTY_SECONDS;
}

/** Nombre stable tiré d'un identifiant (pour des départs différents d'un objet à l'autre). */
function hashId(/** @type {string} */ id) {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  return hash >>> 0;
}

/** @type {ReturnType<typeof buildModels> | null} */
let models = null;
function buildModels() {
  return {
    trunk: mangoTrunk(),
    canopy: mangoCanopy(),
    fruit: mangoFruit(),
    dog: dogParts(),
    bird: birdParts(),
    boat: sailboatParts(),
    coin: coinGeometry(),
  };
}
function getModels() {
  models ??= buildModels();
  return models;
}

/**
 * @param {{ onClick?: () => void }} props
 */
function useTap({ onClick }) {
  return (/** @type {import('@react-three/fiber').ThreeEvent<MouseEvent>} */ event) => {
    if (!onClick || event.delta > 8 || useIslandStore.getState().placing) return;
    event.stopPropagation();
    onClick();
  };
}

// ---------------------------------------------------------------------------------------------
// Manguier : feuilles au vent, mangues qui mûrissent puis tombent, ombre portée
// ---------------------------------------------------------------------------------------------

const MANGO_SPOTS = [
  [0.24, 0.12, 0.16],
  [-0.22, 0.1, 0.18],
  [0.05, 0.06, -0.28],
  [0.3, 0.16, -0.12],
  [-0.18, 0.14, -0.2],
];
const UNRIPE = new Color('#6aa03a');
const TURNING = new Color('#e8c33a');
const RIPE = new Color('#f0892a');

/** @param {{ item: SceneItem }} props */
function MangoTree({ item }) {
  const { trunk, canopy, fruit } = getModels();
  const materials = getMaterials();
  const leaves = useRef(/** @type {import('three').Group | null} */ (null));
  const fruitMeshes = useRef(/** @type {(import('three').Mesh | null)[]} */ ([]));
  const fruits = useRef(
    /** @type {{ stage: 'grow' | 'ripe' | 'fall' | 'lie', age: number, grow: number, hang: number, lie: number, vy: number }[] | null} */ (
      null
    ),
  );
  const phase = useMemo(() => (hashId(item.id) % 1000) / 160, [item.id]);
  const onClick = useTap({ onClick: () => useIslandStore.getState().select(item.id) });

  useFrame((_, delta) => {
    const time = clock.value;
    const party = partying();
    if (leaves.current) {
      const gust = party ? 0.09 : 0.035;
      leaves.current.rotation.z = Math.sin(time * 1.3 + phase) * gust;
      leaves.current.rotation.x = Math.sin(time * 0.9 + phase * 2) * gust * 0.7;
    }
    fruits.current ??= MANGO_SPOTS.map(() => ({
      stage: 'grow',
      age: between(0, 30),
      grow: between(25, 45),
      hang: between(8, 18),
      lie: between(3, 7),
      vy: 0,
    }));
    fruits.current.forEach((state, index) => {
      const mesh = fruitMeshes.current[index];
      if (!mesh) return;
      const [x, y, z] = MANGO_SPOTS[index];
      const material = /** @type {import('three').MeshStandardMaterial} */ (mesh.material);
      state.age += delta;
      if (state.stage === 'grow') {
        const ripeness = Math.min(1, state.age / state.grow);
        mesh.position.set(x, MANGO_TRUNK_TOP + y, z);
        mesh.scale.setScalar(0.35 + 0.65 * ripeness);
        material.color.copy(UNRIPE).lerp(ripeness < 0.6 ? TURNING : RIPE, ripeness < 0.6 ? ripeness / 0.6 : 1);
        if (ripeness >= 0.6) material.color.copy(TURNING).lerp(RIPE, (ripeness - 0.6) / 0.4);
        if (ripeness >= 1) Object.assign(state, { stage: 'ripe', age: 0 });
      } else if (state.stage === 'ripe') {
        // Une mangue mûre tombe toute seule, ou tout de suite pendant la fête.
        if (state.age > state.hang || (party && Math.random() < delta))
          Object.assign(state, { stage: 'fall', age: 0, vy: 0 });
      } else if (state.stage === 'fall') {
        state.vy -= GRAVITY * delta;
        mesh.position.y += state.vy * delta;
        if (mesh.position.y <= 0.05) {
          mesh.position.y = 0.05;
          Object.assign(state, { stage: 'lie', age: 0 });
        }
      } else {
        const fade = state.age > state.lie ? 1 - (state.age - state.lie) / 0.8 : 1;
        mesh.scale.setScalar(Math.max(0.001, fade));
        if (fade <= 0) Object.assign(state, { stage: 'grow', age: 0, grow: between(25, 45), hang: between(8, 18) });
      }
    });
  });

  return (
    <group position={[item.x, PLATEAU_HEIGHT, item.z]} rotation-y={item.rotation * QUARTER} onClick={onClick}>
      <mesh geometry={trunk} material={materials.base} castShadow receiveShadow />
      <group ref={leaves} position-y={MANGO_TRUNK_TOP}>
        <mesh geometry={canopy} material={materials.base} castShadow receiveShadow />
      </group>
      {MANGO_SPOTS.map((_, index) => (
        <mesh
          key={index}
          ref={(mesh) => {
            fruitMeshes.current[index] = mesh;
          }}
          geometry={fruit}
          castShadow
        >
          <meshStandardMaterial color="#6aa03a" roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------------------------------------
// Chien : se promène, court, joue, puis dort à l'ombre d'un arbre (et la nuit, à la niche)
// ---------------------------------------------------------------------------------------------

/** @typedef {'idle' | 'walk' | 'run' | 'play' | 'sleep' | 'party'} DogState */

const DOG_LEGS = [
  [-0.055, 0.11],
  [0.055, 0.11],
  [-0.055, -0.11],
  [0.055, -0.11],
];

/**
 * Point de passage pour contourner la maison (3 × 3 cases au centre).
 *
 * @param {{ x: number, z: number }} from
 * @param {{ x: number, z: number }} to
 */
function detour(from, to) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dz) || 1;
  const along = Math.max(0, Math.min(1, -(from.x * dx + from.z * dz) / (length * length)));
  const nearX = from.x + dx * along;
  const nearZ = from.z + dz * along;
  if (Math.hypot(nearX, nearZ) > 1.9) return null;
  const side = Math.hypot(nearX, nearZ) > 0.01 ? Math.atan2(nearZ, nearX) : Math.atan2(dx, -dz);
  return { x: Math.cos(side) * 2.4, z: Math.sin(side) * 2.4 };
}

/**
 * @param {{ home: SceneItem, island: Island, shade: { x: number, z: number }[] }} props
 */
function Dog({ home, island, shade }) {
  const { dog } = getModels();
  const material = getMaterials().base;
  const root = useRef(/** @type {import('three').Group | null} */ (null));
  const body = useRef(/** @type {import('three').Group | null} */ (null));
  const head = useRef(/** @type {import('three').Group | null} */ (null));
  const tail = useRef(/** @type {import('three').Group | null} */ (null));
  const legs = useRef(/** @type {(import('three').Group | null)[]} */ ([]));
  const cells = useMemo(() => buildableCells(island), [island]);
  // Devant la porte de la niche.
  const door = useMemo(() => {
    const angle = home.rotation * QUARTER;
    return { x: home.x + Math.sin(angle) * 0.45, z: home.z + Math.cos(angle) * 0.45 };
  }, [home]);
  const dogState = useRef({
    state: /** @type {DogState} */ ('idle'),
    timer: 1,
    x: door.x,
    z: door.z,
    heading: 0,
    target: /** @type {{ x: number, z: number } | null} */ (null),
    waypoint: /** @type {{ x: number, z: number } | null} */ (null),
    then: /** @type {DogState} */ ('idle'),
    stride: 0,
    partyAt: 0,
  });

  /** @param {{ x: number, z: number }} target @param {DogState} gait @param {DogState} then */
  function goTo(target, gait, then) {
    const current = dogState.current;
    current.state = gait;
    current.target = target;
    current.waypoint = detour(current, target);
    current.then = then;
  }

  function decide() {
    const current = dogState.current;
    if (night.value > 0.6) {
      goTo(door, 'walk', 'sleep');
      return;
    }
    const roll = Math.random();
    const cell = cells[Math.floor(Math.random() * cells.length)] ?? door;
    if (roll < 0.35) goTo(cell, 'walk', 'idle');
    else if (roll < 0.55) goTo(cell, 'run', 'play');
    else if (roll < 0.75) Object.assign(current, { state: 'play', timer: between(2, 4) });
    else if (roll < 0.9) {
      // Sieste à l'ombre d'un arbre posé, sinon devant la niche.
      const spot = shade[Math.floor(Math.random() * shade.length)];
      goTo(spot ? { x: spot.x + 0.35, z: spot.z + 0.35 } : door, 'walk', 'sleep');
    } else Object.assign(current, { state: 'idle', timer: between(1.5, 4) });
  }

  useFrame((_, delta) => {
    const current = dogState.current;
    const time = clock.value;
    const { partyAt } = useIslandStore.getState();
    if (partyAt !== current.partyAt && partying()) {
      current.partyAt = partyAt;
      Object.assign(current, { state: 'party', timer: PARTY_SECONDS - 1 });
    }

    if (current.state === 'walk' || current.state === 'run') {
      const goal = current.waypoint ?? current.target ?? door;
      const dx = goal.x - current.x;
      const dz = goal.z - current.z;
      const distance = Math.hypot(dx, dz);
      const step = (current.state === 'run' ? 1.9 : 0.75) * delta;
      if (distance <= step) {
        current.x = goal.x;
        current.z = goal.z;
        if (current.waypoint) current.waypoint = null;
        else {
          const then = current.then;
          Object.assign(current, {
            state: then,
            timer: then === 'sleep' ? between(8, 16) : then === 'play' ? between(2, 4) : between(1.5, 4),
          });
        }
      } else {
        current.x += (dx / distance) * step;
        current.z += (dz / distance) * step;
        const heading = Math.atan2(dx, dz);
        let turn = heading - current.heading;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        current.heading += turn * Math.min(1, delta * 8);
      }
    } else {
      current.timer -= delta;
      // La nuit, il reste endormi jusqu'au matin.
      const keepSleeping = current.state === 'sleep' && night.value > 0.6;
      if (current.timer <= 0 && !keepSleeping) decide();
    }

    const moving = current.state === 'walk' || current.state === 'run';
    current.stride += delta * (current.state === 'run' ? 18 : moving ? 10 : 0);
    const swing = moving ? Math.sin(current.stride) * (current.state === 'run' ? 0.9 : 0.55) : 0;
    const sleeping = current.state === 'sleep';
    const jumping = current.state === 'play' || current.state === 'party';
    const hop = jumping ? Math.abs(Math.sin(time * (current.state === 'party' ? 9 : 6))) * 0.18 : 0;

    if (root.current) {
      root.current.position.set(current.x, PLATEAU_HEIGHT + hop, current.z);
      root.current.rotation.y = current.heading + (current.state === 'play' ? time * 3 : 0);
    }
    if (body.current) {
      body.current.position.y = sleeping ? 0.08 : 0.2 + (moving ? Math.abs(Math.sin(current.stride)) * 0.02 : 0);
      body.current.scale.y = sleeping ? 1 + Math.sin(time * 2) * 0.03 : 1;
    }
    legs.current.forEach((leg, index) => {
      if (!leg) return;
      leg.rotation.x = sleeping ? (index < 2 ? -1.45 : 1.45) : index % 3 === 0 ? swing : -swing;
    });
    if (tail.current) {
      const wag = sleeping ? 0 : jumping ? 0.9 : moving ? 0.35 : 0.5;
      tail.current.rotation.y = Math.sin(time * (jumping ? 22 : 12)) * wag;
    }
    if (head.current) {
      head.current.rotation.x = sleeping ? 0.55 : 0;
      head.current.rotation.y = current.state === 'idle' ? Math.sin(time * 0.8) * 0.5 : 0;
    }
  });

  return (
    <group ref={root}>
      <group ref={body} position-y={0.2}>
        <mesh geometry={dog.body} material={material} castShadow />
        <group ref={head} position={[0, 0.09, 0.2]}>
          <mesh geometry={dog.head} material={material} castShadow />
        </group>
        <group ref={tail} position={[0, 0.05, -0.16]} rotation-x={-0.6}>
          <mesh geometry={dog.tail} material={material} />
        </group>
        {DOG_LEGS.map(([x, z], index) => (
          <group
            key={index}
            position={[x, -0.06, z]}
            ref={(leg) => {
              legs.current[index] = leg;
            }}
          >
            <mesh geometry={dog.leg} material={material} castShadow />
          </group>
        ))}
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------------------------
// Fontaine : eau qui coule, reflets, petites éclaboussures
// ---------------------------------------------------------------------------------------------

const DROPS = 28;

/** @param {{ item: SceneItem }} props */
function FountainWater({ item }) {
  const drops = useRef(/** @type {import('three').InstancedMesh | null} */ (null));
  const state = useRef(
    /** @type {{ x: number, y: number, z: number, vx: number, vy: number, vz: number }[] | null} */ (null),
  );

  useFrame((_, delta) => {
    const mesh = drops.current;
    if (!mesh) return;
    const launch = () => {
      const angle = Math.random() * Math.PI * 2;
      const spread = between(0.28, 0.5) * (partying() ? 1.5 : 1);
      return {
        x: 0,
        y: 0.62,
        z: 0,
        vx: Math.cos(angle) * spread,
        vy: between(0.9, 1.25),
        vz: Math.sin(angle) * spread,
      };
    };
    state.current ??= Array.from({ length: DROPS }, () => {
      const drop = launch();
      const age = Math.random() * 0.5;
      return { ...drop, x: drop.vx * age, y: 0.62 + drop.vy * age - 2 * age * age, z: drop.vz * age };
    });
    state.current.forEach((drop, index) => {
      drop.vy -= 4 * delta;
      drop.x += drop.vx * delta;
      drop.y += drop.vy * delta;
      drop.z += drop.vz * delta;
      // Retombée dans le bassin (ou dans la vasque) : une nouvelle goutte part.
      if (drop.y < 0.15 || (Math.hypot(drop.x, drop.z) > 0.4 && drop.y < 0.2)) Object.assign(drop, launch());
      const size = 0.6 + 0.4 * Math.min(1, drop.y);
      mesh.setMatrixAt(index, dropMatrix(drop.x, drop.y, drop.z, size));
    });
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={drops}
      args={[undefined, undefined, DROPS]}
      position={[item.x, PLATEAU_HEIGHT, item.z]}
      frustumCulled={false}
    >
      <sphereGeometry args={[0.022, 6, 4]} />
      <meshStandardMaterial color="#bdf0f5" emissive="#5fd0dc" emissiveIntensity={0.35} roughness={0.05} />
    </instancedMesh>
  );
}

const dropMatrixScratch = new Matrix4();
/** @param {number} x @param {number} y @param {number} z @param {number} scale */
function dropMatrix(x, y, z, scale) {
  return dropMatrixScratch.makeScale(scale, scale * 1.4, scale).setPosition(x, y, z);
}

// ---------------------------------------------------------------------------------------------
// Oiseaux : volent autour de l'île, se posent sur les arbres (ou le toit), repartent
// ---------------------------------------------------------------------------------------------

const BIRDS_PER_FLOCK = 3;

/** @typedef {{ x: number, y: number, z: number }} Point */

/**
 * @param {{ id: string, island: Island, perches: Point[] }} props
 */
function Flock({ id, island, perches }) {
  const { bird } = getModels();
  const material = getMaterials().base;
  const roots = useRef(/** @type {(import('three').Group | null)[]} */ ([]));
  const wings = useRef(/** @type {(import('three').Group | null)[]} */ ([]));
  const seed = useMemo(() => hashId(id), [id]);
  const birds = useRef(
    /** @type {{ mode: 'fly' | 'land' | 'perch' | 'takeoff', timer: number, angle: number, radius: number, height: number, speed: number, from: Point, to: Point, progress: number, position: Point, heading: number }[] | null} */ (
      null
    ),
  );
  const partySeen = useRef(0);

  useFrame((_, delta) => {
    const time = clock.value;
    if (!birds.current) {
      const random = seededRandom(seed);
      birds.current = Array.from({ length: BIRDS_PER_FLOCK }, (_, index) => ({
        mode: 'fly',
        timer: 4 + random() * 8,
        angle: random() * Math.PI * 2,
        radius: island.radius * (0.55 + random() * 0.4) + index * 0.3,
        height: PLATEAU_HEIGHT + 2.2 + random() * 1.6,
        speed: (0.35 + random() * 0.25) * (index % 2 ? 1 : -1),
        from: { x: 0, y: 0, z: 0 },
        to: { x: 0, y: 0, z: 0 },
        progress: 0,
        position: { x: 0, y: 3, z: 0 },
        heading: 0,
      }));
    }
    const { partyAt } = useIslandStore.getState();
    const party = partying();
    const scatter = party && partyAt !== partySeen.current;
    if (scatter) partySeen.current = partyAt;
    const asleep = night.value > 0.7;

    birds.current.forEach((state, index) => {
      const previous = { ...state.position };
      const circle = () => ({
        x: Math.cos(state.angle) * state.radius,
        y: state.height + Math.sin(time * 2 + index) * 0.15,
        z: Math.sin(state.angle) * state.radius,
      });
      // Pendant la fête, tout le monde s'envole.
      if (scatter && (state.mode === 'perch' || state.mode === 'land')) {
        Object.assign(state, { mode: 'takeoff', progress: 0, from: { ...state.position } });
      }
      if (state.mode === 'fly') {
        state.angle += (state.speed * (party ? 2 : 1) * delta * 4) / Math.max(2, state.radius);
        state.position = circle();
        state.timer -= delta;
        if (state.timer <= 0 && !party && perches.length) {
          const perch = perches[Math.floor(Math.random() * perches.length)];
          const offset = (index - 1) * 0.16;
          Object.assign(state, {
            mode: 'land',
            progress: 0,
            from: { ...state.position },
            to: { x: perch.x + offset, y: perch.y, z: perch.z - offset * 0.5 },
          });
        } else if (state.timer <= 0) state.timer = between(4, 9);
      } else if (state.mode === 'land' || state.mode === 'takeoff') {
        state.progress = Math.min(1, state.progress + delta / 1.8);
        if (state.mode === 'takeoff') {
          state.angle += (state.speed * delta * 4) / Math.max(2, state.radius);
          state.to = circle();
        }
        const ease = state.progress * state.progress * (3 - 2 * state.progress);
        state.position = {
          x: state.from.x + (state.to.x - state.from.x) * ease,
          y: state.from.y + (state.to.y - state.from.y) * ease + Math.sin(Math.PI * state.progress) * 0.5,
          z: state.from.z + (state.to.z - state.from.z) * ease,
        };
        if (state.progress >= 1) {
          Object.assign(
            state,
            state.mode === 'land' ? { mode: 'perch', timer: between(4, 11) } : { mode: 'fly', timer: between(6, 14) },
          );
        }
      } else {
        state.timer -= delta;
        // La nuit, ils dorment sur leur branche.
        if (state.timer <= 0 && !asleep)
          Object.assign(state, { mode: 'takeoff', progress: 0, from: { ...state.position } });
      }

      const dx = state.position.x - previous.x;
      const dz = state.position.z - previous.z;
      if (Math.hypot(dx, dz) > 0.0005) state.heading = Math.atan2(dx, dz);
      const root = roots.current[index];
      if (root) {
        const perched = state.mode === 'perch';
        root.position.set(
          state.position.x,
          state.position.y + (perched ? Math.abs(Math.sin(time * 3 + index)) * 0.015 : 0),
          state.position.z,
        );
        root.rotation.y = state.heading + (perched ? Math.sin(time * 0.7 + index * 2) * 0.8 : 0);
        root.rotation.z = state.mode === 'fly' ? Math.sign(state.speed) * -0.25 : 0;
      }
      const flap = state.mode === 'perch' ? 0.15 : Math.sin(time * (state.mode === 'fly' ? 16 : 22) + index) * 0.8;
      for (const side of [0, 1]) {
        const wing = wings.current[index * 2 + side];
        if (wing) wing.rotation.z = flap;
      }
    });
  });

  return Array.from({ length: BIRDS_PER_FLOCK }, (_, index) => (
    <group
      key={index}
      ref={(group) => {
        roots.current[index] = group;
      }}
    >
      <mesh geometry={bird.body} material={material} castShadow />
      {[0, 1].map((side) => (
        <group
          key={side}
          rotation-y={side ? Math.PI : 0}
          ref={(group) => {
            wings.current[index * 2 + side] = group;
          }}
        >
          <mesh geometry={bird.wing} material={material} castShadow />
        </group>
      ))}
    </group>
  ));
}

// ---------------------------------------------------------------------------------------------
// Voilier : fait le tour de l'île en suivant la côte, voile qui bouge
// ---------------------------------------------------------------------------------------------

/** @param {{ id: string, index: number, island: Island }} props */
function Sailboat({ id, index, island }) {
  const { boat } = getModels();
  const material = getMaterials().base;
  const root = useRef(/** @type {import('three').Group | null} */ (null));
  const sail = useRef(/** @type {import('three').Mesh | null} */ (null));
  const start = useMemo(() => ((hashId(id) % 6283) / 1000 + index * 2.1) % (Math.PI * 2), [id, index]);
  const course = useRef({ angle: start, direction: index % 2 ? -1 : 1 });

  useFrame((_, delta) => {
    const time = clock.value;
    const state = course.current;
    /** @param {number} angle */
    const at = (angle) => {
      const distance = island.shoreAt(angle) + 2.3;
      return { x: Math.cos(angle) * distance, z: Math.sin(angle) * distance, distance };
    };
    const here = at(state.angle);
    state.angle += (state.direction * 0.45 * delta) / here.distance;
    const next = at(state.angle + state.direction * 0.02);
    if (root.current) {
      root.current.position.set(here.x, -0.04 + Math.sin(time * 1.6 + index) * 0.025, here.z);
      root.current.rotation.set(0, Math.atan2(next.x - here.x, next.z - here.z), Math.sin(time * 1.1 + index) * 0.05);
    }
    if (sail.current) {
      sail.current.rotation.y = Math.sin(time * 0.7 + index) * 0.18;
      sail.current.scale.x = 1 + Math.sin(time * 1.3 + index) * 0.3;
    }
  });

  return (
    <group ref={root}>
      <mesh geometry={boat.hull} material={material} castShadow />
      <mesh ref={sail} geometry={boat.sail} material={material} castShadow />
    </group>
  );
}

// ---------------------------------------------------------------------------------------------
// Feux d'artifice : partent le soir, et en salve à chaque fête (dépôt, palier franchi)
// ---------------------------------------------------------------------------------------------

const SPARKS = 480;

/** @type {CanvasTexture | null} */
let sparkTexture = null;

/** Étincelle ronde et lumineuse (dégradé), partagée par toutes les étincelles. */
function sparkSprite() {
  if (!sparkTexture) {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext('2d');
    if (context) {
      const glow = context.createRadialGradient(16, 16, 0, 16, 16, 16);
      glow.addColorStop(0, 'rgba(255,255,255,1)');
      glow.addColorStop(0.3, 'rgba(255,255,255,0.9)');
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      context.fillStyle = glow;
      context.fillRect(0, 0, 32, 32);
    }
    sparkTexture = new CanvasTexture(canvas);
  }
  return sparkTexture;
}
const BURST = 46;
const FIREWORK_COLORS = ['#ff5d5d', '#ffd166', '#7bd389', '#5fb8ff', '#ff8fd8', '#ffffff'].map((hex) => new Color(hex));

/** @param {{ launchers: SceneItem[] }} props */
function Fireworks({ launchers }) {
  const points = useRef(/** @type {import('three').Points | null} */ (null));
  const material = useRef(/** @type {import('three').PointsMaterial | null} */ (null));
  const sprite = useMemo(() => sparkSprite(), []);
  const show = useRef({
    sparks:
      /** @type {{ alive: boolean, rocket: boolean, age: number, life: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, color: Color }[]} */ ([]),
    next: /** @type {number[]} */ ([]),
    queue: /** @type {{ at: number, launcher: number }[]} */ ([]),
    partyAt: 0,
  });
  const buffers = useMemo(
    () => ({ positions: new Float32Array(SPARKS * 3).fill(-100), colors: new Float32Array(SPARKS * 3) }),
    [],
  );

  useFrame(({ camera, gl }, delta) => {
    const geometry = points.current?.geometry;
    if (!geometry) return;
    // Taille en pixels (caméra orthographique) : les étincelles grossissent avec le zoom.
    if (material.current) material.current.size = Math.min(18, Math.max(5, camera.zoom * 0.16)) * gl.getPixelRatio();
    const state = show.current;
    const time = clock.value;
    if (!state.sparks.length) {
      state.sparks = Array.from({ length: SPARKS }, () => ({
        alive: false,
        rocket: false,
        age: 0,
        life: 1,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        color: FIREWORK_COLORS[0],
      }));
    }
    const free = () => state.sparks.find((spark) => !spark.alive);
    /** @param {number} index */
    const launch = (index) => {
      const launcher = launchers[index % launchers.length];
      const spark = free();
      if (!launcher || !spark) return;
      Object.assign(spark, {
        alive: true,
        rocket: true,
        age: 0,
        life: between(0.9, 1.3),
        x: launcher.x,
        y: PLATEAU_HEIGHT + 0.45,
        z: launcher.z,
        vx: between(-0.4, 0.4),
        vy: between(4.6, 5.6),
        vz: between(-0.4, 0.4),
        color: FIREWORK_COLORS[5],
      });
    };

    // Le soir : une fusée de temps en temps ; à la fête : une salve.
    const { partyAt } = useIslandStore.getState();
    if (partyAt !== state.partyAt && partying()) {
      state.partyAt = partyAt;
      launchers.forEach((_, index) => {
        for (let shot = 0; shot < 4; shot += 1)
          state.queue.push({ at: time + shot * 0.45 + index * 0.2, launcher: index });
      });
    }
    launchers.forEach((_, index) => {
      state.next[index] ??= time + between(1, 4);
      if (night.value > 0.45 && time >= state.next[index]) {
        launch(index);
        state.next[index] = time + between(2.5, 7);
      }
    });
    state.queue = state.queue.filter((shot) => {
      if (time < shot.at) return true;
      launch(shot.launcher);
      return false;
    });

    const positions = /** @type {Float32Array} */ (geometry.getAttribute('position').array);
    const colors = /** @type {Float32Array} */ (geometry.getAttribute('color').array);
    state.sparks.forEach((spark, index) => {
      if (spark.alive) {
        spark.age += delta;
        spark.vy -= (spark.rocket ? 1.5 : 2.2) * delta;
        if (!spark.rocket) {
          spark.vx *= 1 - delta * 1.2;
          spark.vz *= 1 - delta * 1.2;
        }
        spark.x += spark.vx * delta;
        spark.y += spark.vy * delta;
        spark.z += spark.vz * delta;
        if (spark.age >= spark.life) {
          spark.alive = false;
          if (spark.rocket) {
            // La fusée éclate en étincelles d'une même couleur.
            const color = FIREWORK_COLORS[Math.floor(Math.random() * 5)];
            for (let piece = 0; piece < BURST; piece += 1) {
              const target = free();
              if (!target) break;
              const theta = Math.random() * Math.PI * 2;
              const phi = Math.acos(between(-1, 1));
              const speed = between(1.4, 2.2);
              Object.assign(target, {
                alive: true,
                rocket: false,
                age: 0,
                life: between(1.1, 1.8),
                x: spark.x,
                y: spark.y,
                z: spark.z,
                vx: Math.sin(phi) * Math.cos(theta) * speed,
                vy: Math.cos(phi) * speed,
                vz: Math.sin(phi) * Math.sin(theta) * speed,
                color,
              });
            }
          }
        }
      }
      const fade = spark.alive ? (spark.rocket ? 1 : Math.max(0, 1 - spark.age / spark.life)) : 0;
      positions.set(spark.alive ? [spark.x, spark.y, spark.z] : [0, -100, 0], index * 3);
      colors.set([spark.color.r * fade, spark.color.g * fade, spark.color.b * fade], index * 3);
    });
    geometry.getAttribute('position').needsUpdate = true;
    geometry.getAttribute('color').needsUpdate = true;
  });

  return (
    <points ref={points} frustumCulled={false} renderOrder={5}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[buffers.positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[buffers.colors, 3]} />
      </bufferGeometry>
      <pointsMaterial
        ref={material}
        map={sprite}
        size={8}
        sizeAttenuation={false}
        vertexColors
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
      />
    </points>
  );
}

// ---------------------------------------------------------------------------------------------
// Fête après un dépôt réussi : pièces d'or qui tombent sur l'île
// ---------------------------------------------------------------------------------------------

const COINS = 30;
const coinMatrix = new Matrix4();
const coinScale = new Vector3();

/** @param {{ island: Island }} props */
function Coins({ island }) {
  const { coin } = getModels();
  const mesh = useRef(/** @type {import('three').InstancedMesh | null} */ (null));
  const rain = useRef({
    partyAt: 0,
    coins: /** @type {{ x: number, y: number, z: number, vy: number, spin: number, landed: number }[]} */ ([]),
  });

  useFrame((_, delta) => {
    const coins = mesh.current;
    if (!coins) return;
    const state = rain.current;
    const { partyAt } = useIslandStore.getState();
    if (partyAt !== state.partyAt && partying()) {
      state.partyAt = partyAt;
      const spread = Math.max(2, island.radius - 2);
      state.coins = Array.from({ length: COINS }, () => {
        const angle = Math.random() * Math.PI * 2;
        const distance = Math.sqrt(Math.random()) * spread;
        return {
          x: Math.cos(angle) * distance,
          y: PLATEAU_HEIGHT + between(5, 10),
          z: Math.sin(angle) * distance,
          vy: 0,
          spin: Math.random() * Math.PI,
          landed: -1,
        };
      });
    }
    if (!partying()) {
      coins.count = 0;
      return;
    }
    const ground = PLATEAU_HEIGHT + 0.06;
    state.coins.forEach((piece, index) => {
      piece.spin += delta * 6;
      if (piece.landed < 0) {
        piece.vy -= GRAVITY * 0.6 * delta;
        piece.y += piece.vy * delta;
        if (piece.y <= ground) {
          piece.y = ground;
          if (piece.vy < -2) piece.vy = -piece.vy * 0.35;
          else piece.landed = 0;
        }
      } else piece.landed += delta;
      const scale = piece.landed > 1.2 ? Math.max(0.001, 1 - (piece.landed - 1.2) / 0.6) : 1;
      coinMatrix.makeRotationY(piece.spin).scale(coinScale.setScalar(scale)).setPosition(piece.x, piece.y, piece.z);
      coins.setMatrixAt(index, coinMatrix);
    });
    coins.count = state.coins.length;
    coins.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[coin, getMaterials().gold, COINS]} count={0} frustumCulled={false} castShadow />
  );
}

/** Lance la fête demandée dès que la scène dessine sa première image. */
function PartyStarter() {
  useFrame(() => {
    if (useIslandStore.getState().partyPending) useIslandStore.getState().startParty();
  });
  return null;
}

// ---------------------------------------------------------------------------------------------
// Tous les objets vivants d'une île
// ---------------------------------------------------------------------------------------------

/**
 * @param {{
 *   island: Island,
 *   items: SceneItem[],
 *   roaming: { id: string, kind: string }[],
 *   roofHeight: number,
 *   movingId: string | null,
 * }} props
 */
export function Living({ island, items, roaming, roofHeight, movingId }) {
  const shown = useMemo(() => items.filter((item) => item.id !== movingId), [items, movingId]);
  const trees = useMemo(() => shown.filter((item) => item.kind in TREE_TOPS), [shown]);
  const perches = useMemo(
    () => [
      ...trees.map((tree) => ({ x: tree.x, y: PLATEAU_HEIGHT + TREE_TOPS[tree.kind], z: tree.z })),
      { x: 0, y: PLATEAU_HEIGHT + roofHeight, z: 0 },
    ],
    [trees, roofHeight],
  );
  const launchers = useMemo(() => shown.filter((item) => item.kind === 'fireworks'), [shown]);
  const boats = roaming.filter((entry) => entry.kind === 'sailboat');

  return (
    <>
      {shown
        .filter((item) => item.kind === 'mango')
        .map((item) => (
          <MangoTree key={item.id} item={item} />
        ))}
      {shown
        .filter((item) => item.kind === 'dog')
        .map((item) => (
          <Dog key={item.id} home={item} island={island} shade={trees} />
        ))}
      {shown
        .filter((item) => item.kind === 'fountain')
        .map((item) => (
          <FountainWater key={item.id} item={item} />
        ))}
      {roaming
        .filter((entry) => entry.kind === 'birds')
        .map((entry) => (
          <Flock key={entry.id} id={entry.id} island={island} perches={perches} />
        ))}
      {boats.map((entry, index) => (
        <Sailboat key={entry.id} id={entry.id} index={index} island={island} />
      ))}
      {launchers.length ? <Fireworks launchers={launchers} /> : null}
      <Coins island={island} />
      <PartyStarter />
    </>
  );
}
