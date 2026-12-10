import { Color, MeshBasicMaterial, MeshStandardMaterial, ShaderMaterial } from 'three';
import { DEEP_SEABED } from './terrain-mesh';

// Matières partagées par toute la scène (créées une fois, dans le navigateur).

/** Horloge commune des animations (eau, écume). */
export const clock = { value: 0 };

/** Nuit : 0 en plein jour, 1 en pleine nuit (fenêtres et lampes allumées). */
export const night = { value: 0 };

/** @type {ReturnType<typeof createMaterials> | null} */
let materials = null;

function createMaterials() {
  const base = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  const glow = new MeshStandardMaterial({
    color: '#5d7480',
    roughness: 0.3,
    metalness: 0.1,
    emissive: new Color('#ffd27a'),
    emissiveIntensity: 0,
  });
  const pool = new MeshStandardMaterial({ color: '#38c5d0', roughness: 0.08, metalness: 0.1 });
  const gold = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.32,
    metalness: 0.45,
    emissive: new Color('#7a5a10'),
    emissiveIntensity: 0.25,
  });
  const terrain = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const seabed = new MeshStandardMaterial({ color: DEEP_SEABED, roughness: 1, metalness: 0 });
  const ghost = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, transparent: true, opacity: 0.72 });
  const cells = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.3, depthWrite: false });
  const chosen = new MeshBasicMaterial({ color: '#ff7a59', transparent: true, opacity: 0.6, depthWrite: false });
  const ring = new MeshBasicMaterial({ color: '#ff7a59', transparent: true, opacity: 0.9, depthWrite: false });
  const foam = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: clock, uStrength: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec2 phase;
      varying vec2 vPhase;
      void main() {
        vPhase = phase;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uStrength;
      varying vec2 vPhase;
      void main() {
        float wave = 0.5 + 0.5 * sin(vPhase.x * 26.0 + uTime * 1.7);
        float edge = (1.0 - vPhase.y) * smoothstep(0.0, 0.25, vPhase.y + 0.05 * wave);
        gl_FragColor = vec4(1.0, 1.0, 1.0, edge * (0.25 + 0.45 * wave) * uStrength);
      }`,
  });
  return { base, glow, pool, gold, terrain, seabed, ghost, cells, chosen, ring, foam };
}

export function getMaterials() {
  materials ??= createMaterials();
  return materials;
}

/**
 * Eau : turquoise transparente (le sable se voit au bord), vagues en qualité haute.
 *
 * @param {boolean} waves
 */
export function waterMaterial(waves) {
  const material = new MeshStandardMaterial({
    color: '#17a9b3',
    transparent: true,
    opacity: 0.74,
    // Les crêtes des vagues ne doivent pas découper l'écume dessinée juste après.
    depthWrite: false,
    roughness: 0.12,
    metalness: 0.08,
  });
  if (waves) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = clock;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          transformed.z += sin(position.x * 0.55 + uTime * 1.1) * 0.035 + sin(position.y * 0.8 + uTime * 0.7) * 0.03;`,
        );
    };
  }
  return material;
}
