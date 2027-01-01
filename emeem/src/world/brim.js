import * as THREE from 'three';
import { lakeCentreZ, LAKE_HALF_Z } from './biome.js';

/**
 * world/brim.js - the edge of the falls, for everybody who draws something that ends there.
 *
 * The lake, the sand on either side of it and the cloud that stands behind (entities/fallsClouds.js)
 * have to run out into ONE mist, of one colour and along one line, or there is a seam. So the three
 * of them ask here.
 */

/** The colour of the mist right over the edge. entities/fallsClouds.js sets it by the hour, for it is the foot of that cloud. */
export const MIST = { value: new THREE.Vector3(0.70, 0.74, 0.79) };
/** 1 while the cloud stands there, 0 once you have gone over. Set by entities/falls.js. */
export const VEILED = { value: 0 };

/** Where the water ends at that x: the twin of fallsLipZ() in biome.js. */
export const LIP = /* glsl */`
float lipAt( float x ) { return ${(lakeCentreZ(0) - LAKE_HALF_Z).toFixed(1)} - sin( x / 19.0 ) * 4.0 - sin( x / 7.0 + 1.7 ) * 2.0; }
`;
