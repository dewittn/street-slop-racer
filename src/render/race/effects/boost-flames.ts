import * as THREE from "three";
import look from "../../../../config/race-look.json";
import { SEE_THROUGH_ORDER } from "../../draw-order";

const VERTEX = `
attribute float strength;
varying vec2 vUv;
varying float vStrength;
void main() {
  vUv = uv;
  vStrength = strength;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
}`;

const FRAGMENT = `
varying vec2 vUv;
varying float vStrength;
uniform float time;
uniform vec3 core;
uniform vec3 body;
uniform vec3 edge;
float hash( float n ) { return fract( sin( n ) * 43758.5453 ); }
float flicker( float p ) { float i = floor( p ); return mix( hash( i ), hash( i + 1.0 ), fract( p ) ); }
void main() {
  float along = vUv.y;
  float across = abs( vUv.x * 2.0 - 1.0 );
  float reach = 0.72 + 0.28 * flicker( time * 31.0 + vStrength * 9.0 );
  float t = along / reach;
  float ragged = flicker( along * 9.0 - time * 38.0 ) * 0.22 * along;
  float radius = mix( 0.3, 0.72, smoothstep( 0.0, 0.25, t ) ) * sqrt( max( 0.0, 1.0 - t ) ) + ragged + 0.001;
  float shape = ( 1.0 - smoothstep( radius * 0.1, radius, across ) ) * ( 1.0 - smoothstep( 0.55, 1.0, t ) );
  float hot = ( 1.0 - smoothstep( 0.0, radius * 0.6, across ) ) * ( 1.0 - smoothstep( 0.1, 0.6, t ) );
  vec3 color = mix( body, edge, smoothstep( 0.25, 0.9, t + across * 0.4 ) );
  color = mix( color, core, hot );
  gl_FragColor = vec4( color * shape * vStrength * 1.9, 1.0 );
}`;

export class BoostFlames {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly #strengths: THREE.InstancedBufferAttribute;
  readonly #matrix = new THREE.Matrix4();
  readonly #offset = new THREE.Matrix4();

  constructor(capacity: number) {
    const { core, body, edge } = look.boostFlames;
    const geometry = crossedPlanes();
    this.#strengths = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("strength", this.#strengths);
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        time: { value: 0 },
        core: { value: new THREE.Color(core) },
        body: { value: new THREE.Color(body) },
        edge: { value: new THREE.Color(edge) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = SEE_THROUGH_ORDER.boostFlames;
    this.mesh.count = 0;
  }

  begin(dt: number): void {
    this.mesh.count = 0;
    this.mesh.material.uniforms.time.value += dt;
  }

  add(body: THREE.Matrix4, [x, y, z]: readonly number[], strength: number): void {
    const { length, width } = look.boostFlames;
    this.#offset.makeScale(width, width, length * (0.45 + strength * 0.55)).setPosition(x, y, z);
    this.#matrix.multiplyMatrices(body, this.#offset);
    this.mesh.setMatrixAt(this.mesh.count, this.#matrix);
    this.#strengths.setX(this.mesh.count, strength);
    this.mesh.count += 1;
  }

  commit(): void {
    this.mesh.visible = this.mesh.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.#strengths.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}

function crossedPlanes(): THREE.BufferGeometry {
  const corners = [
    [-0.5, 0, 0, 0, 0],
    [0.5, 0, 0, 1, 0],
    [0.5, 0, 1, 1, 1],
    [-0.5, 0, 1, 0, 1],
  ];
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const angle of [0, Math.PI / 3, (Math.PI * 2) / 3]) {
    const first = positions.length / 3;
    for (const [x, , z, u, v] of corners) {
      positions.push(x * Math.cos(angle), x * Math.sin(angle), z);
      uvs.push(u, v);
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}
