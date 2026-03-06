import * as React from 'react';
import { useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export type AgentMode = 'organic' | 'cube' | 'pyramid' | 'intact';

export function Blob({ 
  isSpeaking = false, 
  intensity = 1, 
  mode = 'organic',
  growth = 1.0,
  twist = 0.0
}: { 
  isSpeaking?: boolean, 
  intensity?: number,
  mode?: AgentMode,
  growth?: number,
  twist?: number
}) {
  const pointsRef = React.useRef<THREE.Points>(null);
  const materialRef = React.useRef<THREE.ShaderMaterial>(null);

  const count = 20000;
  const positions = React.useMemo(() => {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 2 - 1);
      const r = 1.5;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pos[i * 3 + 2] = r * Math.cos(phi);
    }
    return pos;
  }, []);

  const randoms = React.useMemo(() => {
    const r = new Float32Array(count);
    for (let i = 0; i < count; i++) r[i] = Math.random();
    return r;
  }, []);

  const uniforms = React.useMemo(() => ({
    uTime: { value: 0 },
    uIntensity: { value: 0.3 },
    uSpeaking: { value: 0.0 },
    uMorphCube: { value: 0.0 },
    uMorphPyramid: { value: 0.0 },
    uMorphIntact: { value: 0.0 },
    uColorMode: { value: 0.0 },
    uDensity: { value: 1.0 },
    uTransition: { value: 0.0 },
    uGrowth: { value: 1.0 },
    uTwist: { value: 0.0 },
  }), []);

  const lastMode = React.useRef(mode);
  const transitionTime = React.useRef(0);

  useFrame((state) => {
    const { clock } = state;
    const delta = state.clock.getDelta();

    if (lastMode.current !== mode) {
      transitionTime.current = 1.0;
      lastMode.current = mode;
    }

    if (transitionTime.current > 0) {
      transitionTime.current -= delta * 1.66; // Total duration ~0.6s
    }
    const t = Math.max(0, transitionTime.current);

    if (materialRef.current) {
      materialRef.current.uniforms.uTime.value = clock.getElapsedTime();
      // uTransition will go 0 -> 1 -> 0 over 0.6s
      // We use a sine curve to make it smooth
      materialRef.current.uniforms.uTransition.value = Math.sin(t * Math.PI);
      
      materialRef.current.uniforms.uGrowth.value = THREE.MathUtils.lerp(
        materialRef.current.uniforms.uGrowth.value,
        growth,
        0.1
      );
      materialRef.current.uniforms.uTwist.value = THREE.MathUtils.lerp(
        materialRef.current.uniforms.uTwist.value,
        twist,
        0.1
      );

      materialRef.current.uniforms.uIntensity.value = THREE.MathUtils.lerp(
        materialRef.current.uniforms.uIntensity.value,
        intensity,
        0.1
      );
      materialRef.current.uniforms.uSpeaking.value = THREE.MathUtils.lerp(
        materialRef.current.uniforms.uSpeaking.value,
        isSpeaking ? 1.0 : 0.0,
        0.1
      );
      
      materialRef.current.uniforms.uMorphCube.value = THREE.MathUtils.lerp(
        materialRef.current.uniforms.uMorphCube.value,
        mode === 'cube' ? 1.0 : 0.0,
        0.05
      );
      materialRef.current.uniforms.uMorphPyramid.value = THREE.MathUtils.lerp(
        materialRef.current.uniforms.uMorphPyramid.value,
        mode === 'pyramid' ? 1.0 : 0.0,
        0.05
      );
      materialRef.current.uniforms.uMorphIntact.value = THREE.MathUtils.lerp(
        materialRef.current.uniforms.uMorphIntact.value,
        mode === 'intact' ? 1.0 : 0.0,
        0.05
      );

      let colorIdx = 0;
      let density = 1.0;
      if (mode === 'cube') colorIdx = 1;
      else if (mode === 'pyramid') colorIdx = 2;
      else if (mode === 'intact') {
        colorIdx = 3;
        density = 0.6;
      }
      
      materialRef.current.uniforms.uColorMode.value = THREE.MathUtils.lerp(
        materialRef.current.uniforms.uColorMode.value,
        colorIdx,
        0.1
      );
      materialRef.current.uniforms.uDensity.value = THREE.MathUtils.lerp(
        materialRef.current.uniforms.uDensity.value,
        density,
        0.1
      );
    }

    if (pointsRef.current) {
      pointsRef.current.rotation.y = clock.getElapsedTime() * 0.1;
    }
  });

  const vertexShader = `
    varying vec3 vColor;
    varying float vDiscard;
    attribute float aRandom;
    uniform float uTime;
    uniform float uIntensity;
    uniform float uSpeaking;
    uniform float uMorphCube;
    uniform float uMorphPyramid;
    uniform float uMorphIntact;
    uniform float uColorMode;
    uniform float uDensity;
    uniform float uTransition;
    uniform float uGrowth;
    uniform float uTwist;

    vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x, 289.0);}
    vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}

    float snoise(vec3 v){ 
      const vec2  C = vec2(1.0/6.0, 1.0/3.0) ;
      const vec4  D = vec4(0.0, 0.5, 1.0, 2.0);
      vec3 i  = floor(v + dot(v, C.yyy) );
      vec3 x0 =   v - i + dot(i, C.xxx) ;
      vec3 g = step(x0.yzx, x0.xyz);
      vec3 l = 1.0 - g;
      vec3 i1 = min( g.xyz, l.zxy );
      vec3 i2 = max( g.xyz, l.zxy );
      vec3 x1 = x0 - i1 + 1.0 * C.xxx;
      vec3 x2 = x0 - i2 + 2.0 * C.xxx;
      vec3 x3 = x0 - 1. + 3.0 * C.xxx;
      i = mod(i, 289.0 ); 
      vec4 p = permute( permute( permute( 
                 i.z + vec4(0.0, i1.z, i2.z, 1.0 ))
               + i.y + vec4(0.0, i1.y, i2.y, 1.0 )) 
               + i.x + vec4(0.0, i1.x, i2.x, 1.0 ));
      float n_ = 1.0/7.0;
      vec3  ns = n_ * D.wyz - D.xzx;
      vec4 j = p - 49.0 * floor(p * ns.z *ns.z);
      vec4 x_ = floor(j * ns.z);
      vec4 y_ = floor(j - 7.0 * x_ );
      vec4 x = x_ *ns.x + ns.yyyy;
      vec4 y = y_ *ns.x + ns.yyyy;
      vec4 h = 1.0 - abs(x) - abs(y);
      vec4 b0 = vec4( x.xy, y.xy );
      vec4 b1 = vec4( x.zw, y.zw );
      vec4 s0 = floor(b0)*2.0 + 1.0;
      vec4 s1 = floor(b1)*2.0 + 1.0;
      vec4 sh = -step(h, vec4(0.0));
      vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy ;
      vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww ;
      vec3 p0 = vec3(a0.xy,h.x);
      vec3 p1 = vec3(a0.zw,h.y);
      vec3 p2 = vec3(a1.xy,h.z);
      vec3 p3 = vec3(a1.zw,h.w);
      vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2, p2), dot(p3,p3)));
      p0 *= norm.x;
      p1 *= norm.y;
      p2 *= norm.z;
      p3 *= norm.w;
      vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
      m = m * m;
      return 42.0 * dot( m*m, vec4( dot(p0,x0), dot(p1,x1), 
                                    dot(p2,x2), dot(p3,x3) ) );
    }

    void main() {
      vDiscard = aRandom > uDensity ? 1.0 : 0.0;
      float maxCoord = max(abs(position.x), max(abs(position.y), abs(position.z)));
      vec3 cubePos = position / maxCoord * 1.5;
      float h = 1.5;
      float py = position.y + h;
      float s = py / (2.0 * h);
      float pMax = max(abs(position.x), abs(position.z));
      vec3 pyramidPos = vec3(position.x / pMax * s * 1.5, position.y, position.z / pMax * s * 1.5);

      vec3 morphedPosition = position;
      morphedPosition = mix(morphedPosition, cubePos, uMorphCube);
      morphedPosition = mix(morphedPosition, pyramidPos, uMorphPyramid);

      float noise = snoise(morphedPosition * 1.5 + uTime * 0.2);
      float speakingNoise = uSpeaking * snoise(morphedPosition * 4.0 + uTime * 1.5) * 0.4;
      float displacementScale = 1.0 - (uMorphCube + uMorphPyramid + uMorphIntact);
      
      // Transition swirl and squeeze effect
      float swirl = (uTransition * 10.0) + (uTwist * 20.0 * (1.0 - uGrowth));
      float squeeze = (1.0 - pow(uTransition, 0.5)) * uGrowth; // Squeeze to dot
      
      mat3 rotation = mat3(
        cos(swirl), 0.0, sin(swirl),
        0.0, 1.0, 0.0,
        -sin(swirl), 0.0, cos(swirl)
      );
      
      vec3 normal = normalize(morphedPosition);
      vec3 finalPosition = (rotation * morphedPosition) * squeeze + normal * ((noise * uIntensity + speakingNoise) * displacementScale);
      
      // Sink into floor when shrinking
      finalPosition.y -= (1.0 - uGrowth) * 7.0;
      
      vec3 blue = mix(vec3(0.0, 0.4, 0.8), vec3(0.0, 1.0, 1.0), uSpeaking + noise * 0.5);
      vec3 yellow = mix(vec3(0.8, 0.6, 0.0), vec3(1.0, 1.0, 0.0), uSpeaking + noise * 0.5);
      vec3 green = mix(vec3(0.0, 0.6, 0.2), vec3(0.2, 1.0, 0.4), uSpeaking + noise * 0.5);
      vec3 red = mix(vec3(0.8, 0.1, 0.1), vec3(1.0, 0.3, 0.3), uSpeaking + noise * 0.5);

      vec3 color = blue;
      if (uColorMode < 0.5) color = blue;
      else if (uColorMode < 1.5) color = yellow;
      else if (uColorMode < 2.5) color = green;
      else color = red;
      
      // Flash white during transition - significantly reduced
      vColor = mix(color, vec3(1.0, 1.0, 1.0), uTransition * 0.2);
      
      vec4 mvPosition = modelViewMatrix * vec4(finalPosition, 1.0);
      
      // Minimal point size spike during transition
      gl_PointSize = (60.0 / -mvPosition.z) * (1.0 + (uSpeaking * 2.0 + noise * 0.5) * displacementScale + uTransition * 1.0);
      
      gl_Position = projectionMatrix * mvPosition;
    }
  `;

  const fragmentShader = `
    varying vec3 vColor;
    varying float vDiscard;
    void main() {
      if (vDiscard > 0.5) discard;
      float dist = length(gl_PointCoord - vec2(0.5));
      if (dist > 0.5) discard;
      float alpha = smoothstep(0.5, 0.1, dist);
      gl_FragColor = vec4(vColor, alpha * 0.6);
    }
  `;

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={positions.length / 3} array={positions} itemSize={3} />
        <bufferAttribute attach="attributes-aRandom" count={randoms.length} array={randoms} itemSize={1} />
      </bufferGeometry>
      <shaderMaterial
        ref={materialRef}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}
