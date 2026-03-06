import * as React from 'react';
import { useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export function Floor({ avatarPosition }: { avatarPosition: THREE.Vector3 }) {
  const meshRef = React.useRef<THREE.InstancedMesh>(null);
  const gridSize = 80; // Even larger grid for clear infinity feel
  const count = gridSize * gridSize;
  const spacing = 1.05;

  // Use a stable noise function or hash for heights instead of a fixed array
  // to support "infinite" scrolling without popping
  const getBlockHeight = (x: number, z: number) => {
    const h = (Math.sin(x * 0.5) * Math.cos(z * 0.5) * 0.5 + 0.5);
    if (h > 0.8) return 2 + h * 2;
    if (h > 0.4) return 2 + h;
    return 2;
  };

  const tempObject = React.useMemo(() => new THREE.Object3D(), []);
  const tempColor = React.useMemo(() => new THREE.Color(), []);

  // Create rounded box geometry once
  const geometry = React.useMemo(() => new RoundedBoxGeometry(1, 1, 1, 6, 0.15), []);

  // Initialize instance colors
  React.useEffect(() => {
    if (meshRef.current) {
      const colorArray = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        colorArray[i * 3] = 1.0;
        colorArray[i * 3 + 1] = 1.0;
        colorArray[i * 3 + 2] = 1.0;
      }
      meshRef.current.instanceColor = new THREE.InstancedBufferAttribute(colorArray, 3);
    }
  }, [count]);

  useFrame((state) => {
    if (!meshRef.current) return;
    
    const time = state.clock.getElapsedTime();
    let i = 0;
    let closestId = -1;
    let minDistance = Infinity;

    // Snap grid to avatar position to create infinite scrolling effect
    const snapX = Math.floor(avatarPosition.x / spacing);
    const snapZ = Math.floor(avatarPosition.z / spacing);

    for (let x = -gridSize / 2; x < gridSize / 2; x++) {
      for (let z = -gridSize / 2; z < gridSize / 2; z++) {
        const id = i++;
        const gridX = x + snapX;
        const gridZ = z + snapZ;
        const xPos = gridX * spacing;
        const zPos = gridZ * spacing;
        
        // Distance to avatar on XZ plane
        const dx = xPos - avatarPosition.x;
        const dz = zPos - avatarPosition.z;
        const distSq = dx * dx + dz * dz;
        const dist = Math.sqrt(distSq);

        if (dist < minDistance) {
          minDistance = dist;
          closestId = id;
        }

        const baseH = getBlockHeight(gridX, gridZ);
        let h = baseH + Math.sin(time * 0.5 + gridX * 0.2 + gridZ * 0.2) * 0.1;
        let yOffset = 0;
        let zOffset = 0;

        // Proximity animation (Circular proximity)
        if (dist < 3.0) {
          const strength = 1.0 - dist / 3.0;
          yOffset = Math.sin(time * 0.8) * 0.3 * strength;
          zOffset = Math.sin(time * 0.5 + gridX * 0.5) * 0.6 * strength;
        }
        
        tempObject.position.set(xPos, h / 2 + yOffset, zPos + zOffset);
        tempObject.scale.set(1, h, 1);
        tempObject.updateMatrix();
        meshRef.current.setMatrixAt(id, tempObject.matrix);

        // Sharp white color for all blocks - no fading
        tempColor.set('#ffffff');
        meshRef.current.setColorAt(id, tempColor);
      }
    }

    // Apply glow to center-most block
    if (closestId !== -1) {
      tempColor.set('#ffffff').multiplyScalar(2.0); // Brighter white glow
      meshRef.current.setColorAt(closestId, tempColor);
    }

    meshRef.current.instanceMatrix.needsUpdate = true;
    if (meshRef.current.instanceColor) meshRef.current.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[geometry, undefined, count]}>
      <meshPhysicalMaterial 
        vertexColors={true}
        roughness={0.05} 
        metalness={0.6}
        clearcoat={1.0}
        clearcoatRoughness={0.01}
        reflectivity={1.0}
        envMapIntensity={2.5}
      />
    </instancedMesh>
  );
}
