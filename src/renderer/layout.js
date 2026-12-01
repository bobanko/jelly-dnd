import Levels from '../world/levels.js';
export const PORTAL_LIMIT = Levels.limits.portals,
  PORTAL_FLOATS = 12,
  GOALS_OFFSET = 56 + PORTAL_LIMIT * PORTAL_FLOATS,
  TORCHES_OFFSET = GOALS_OFFSET + 40,
  BODY3_OFFSET = TORCHES_OFFSET + 32,
  BODY4_OFFSET = BODY3_OFFSET + 4,
  BODY_SLOTS_OFFSET = BODY4_OFFSET + 4,
  FINISH_OFFSET = BODY_SLOTS_OFFSET + 8,
  GOAL_SLOTS_OFFSET = FINISH_OFFSET + 4,
  // Light from the depths: rgb colour and strength.
  DEPTH_GLOW_OFFSET = GOAL_SLOTS_OFFSET + 8,
  // See-through halo per jelly: lattice centre and how hidden it is (0..1).
  REVEAL_OFFSET = DEPTH_GLOW_OFFSET + 4,
  // Low fog footprint: centre XZ and half extents XZ.
  FOG_OFFSET = REVEAL_OFFSET + 20,
  // Control keys around idle jellies: a count, then two vec4s per key (see floorKeyVS).
  KEYS_OFFSET = FOG_OFFSET + 4,
  KEY_LIMIT = 20,
  // Glow over lava pools: a count, then two vec4s per patch (see lavaLights in lava.js).
  LAVA_LIGHTS_OFFSET = KEYS_OFFSET + 4 + KEY_LIMIT * 8,
  LAVA_LIGHT_LIMIT = 16,
  // Spark emitters over lava (see lavaSparks): two vec4s each, in an instance buffer.
  LAVA_SPARK_LIMIT = 256,
  // The level's mood: x is how dark (Dark World) it is, 0..1 (see levelMood in renderer.js).
  MOOD_OFFSET = LAVA_LIGHTS_OFFSET + 4 + LAVA_LIGHT_LIMIT * 8,
  SCENE_FLOATS = MOOD_OFFSET + 4;
// Labels in the floor key atlas, 8 per row; arrows share the first one and are turned.
export const KEY_GLYPHS = [
  '↑',
  'W',
  'A',
  'S',
  'D',
  'I',
  'J',
  'K',
  'L',
  'T',
  'F',
  'G',
  'H',
  '8',
  '4',
  '5',
  '6',
];
// Floating dust motes at 100% density; the developer slider goes up to 300%.
export const DUST_MOTES = 128;
