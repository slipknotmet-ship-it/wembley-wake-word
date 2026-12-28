import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * engine/handAsset.js
 *
 * Fetches the hand. One function, no state, so it can sit in a loading screen's
 * list beside everything else that has to arrive.
 */

/** Relative to the page, not to the site root: the game is served from a sub-path. */
const HAND_URL = './assets/hand.glb';

/**
 * @returns {Promise<object|null>} the parsed GLTF, or null if it could not be had.
 * Never rejects. The hand has a stand-in body for exactly this case, and a
 * dropped connection must cost the player a prettier hand, not the game.
 */
export async function loadHandModel() {
  try {
    return await new GLTFLoader().loadAsync(HAND_URL);
  } catch (err) {
    console.warn('[hand] model not loaded, using the simple one:', err && err.message);
    return null;
  }
}
