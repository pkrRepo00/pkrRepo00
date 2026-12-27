import { covers, examples } from './starters.ts'
import { normalize, type PublicPrompt } from './model.ts'

export const templates: Record<string, Template> = {
  photo: {
    type: 'Image',
    model: '',
    ratio: '16:9',
    resolution: '4K',
    style: 'photorealistic, natural textures, deliberate composition, cinematic lighting',
    tags: 'photorealistic, cinematic, detailed',
    negative: 'blurry, low resolution, distorted anatomy, extra fingers, watermark, text artifacts',
    body: 'Create a photorealistic image of [SUBJECT].\n\nComposition: [FRAMING AND VISUAL HIERARCHY]\nEnvironment: [LOCATION AND BACKGROUND]\nLighting: [LIGHT SOURCE, QUALITY, DIRECTION]\nLens / perspective: [LENS AND CAMERA ANGLE]\nMaterials and details: [IMPORTANT TEXTURES]\nMood and palette: [MOOD, COLORS]\nQuality: clean details, coherent anatomy, realistic textures.',
  },
  product: {
    type: 'Image',
    model: '',
    ratio: '1:1',
    resolution: '4K',
    style: 'premium studio product photography, softbox lighting, crisp material detail',
    tags: 'product-shot, studio, commercial, premium',
    negative: 'dust, scratches, warped logo, extra objects, clutter, low quality, text artifacts',
    body: 'Create a premium product photograph of [PRODUCT].\n\nProduct details: [SHAPE, MATERIAL, COLOR, FINISH]\nBackdrop: [BACKGROUND AND SURFACE]\nComposition: clean hero framing with negative space.\nLighting: controlled studio softboxes, realistic reflections, natural contact shadow.\nCamera: [ANGLE AND LENS]\nBrand mood: [MOOD AND COLOR PALETTE]\nKeep the product geometry accurate and the frame uncluttered.',
  },
  anime: {
    type: 'Image',
    model: '',
    ratio: '2:3',
    resolution: '2K',
    style: 'anime illustration, expressive linework, detailed lighting, cohesive palette',
    tags: 'anime, character-design, concept-art, illustration',
    negative: 'inconsistent face, uneven eyes, extra limbs, unreadable text, muddy colors',
    body: 'Illustrate [CHARACTER OR SCENE] in a polished anime / concept-art style.\n\nCharacter / subject: [DESIGN AND DISTINCTIVE FEATURES]\nPose and expression: [POSE, GESTURE, EMOTION]\nSetting: [ENVIRONMENT AND ATMOSPHERE]\nComposition: [CAMERA ANGLE AND FRAMING]\nLighting: [LIGHTING DESIGN]\nPalette: [COLOR STORY]\nMaintain consistent proportions, expressive details, and a clear silhouette.',
  },
  video: {
    type: 'Video',
    model: '',
    ratio: '16:9',
    resolution: '1080p',
    duration: '8',
    fps: '24',
    style: 'cinematic, motivated lighting, natural motion, filmic color grade',
    camera: 'slow dolly-in',
    tags: 'cinematic, video, dolly-in, 24fps',
    negative: 'flicker, jitter, frame warping, morphing objects, unstable identity',
    body: 'Create an [8-second] cinematic video of [SUBJECT] doing [ACTION].\n\nOpening frame: [SCENE AND COMPOSITION]\nAction: [CLEAR MOTION WITH BEGINNING, MIDDLE, END]\nCamera: [MOVEMENT, LENS, ANGLE]\nEnvironment: [SETTING AND BACKGROUND MOTION]\nLighting and color: [LIGHT SOURCE AND COLOR GRADE]\nMotion: smooth, physically plausible, consistent subject identity.\nEnding frame: [FINAL COMPOSITION OR LOOP POINT]',
  },
  i2v: {
    type: 'Image-to-Video',
    model: '',
    ratio: '9:16',
    resolution: '1080p',
    duration: '5',
    fps: '24',
    style: 'subtle cinematic movement, realistic physics',
    camera: 'slow push-in with gentle parallax',
    tags: 'image-to-video, motion, cinematic, loop',
    negative: 'face drift, identity change, flicker, warping, melting, extra limbs',
    body: 'Animate the supplied reference image without changing its identity or composition.\n\nPrimary motion: [ONE CLEAR, BELIEVABLE ACTION]\nSecondary motion: [HAIR, FABRIC, FOG, WATER, LIGHTS]\nCamera movement: [SLOW PAN / PUSH-IN / ORBIT]\nPreserve: subject identity, face, clothing, object shapes, lighting direction, and key background details.\nAvoid: sudden cuts, shape-shifting, unmotivated movement, flicker.\nEnd on a stable frame that can transition smoothly.',
  },
  character: {
    type: 'Image',
    model: '',
    ratio: '2:3',
    resolution: '2K',
    style: 'character reference sheet, consistent proportions, neutral studio lighting',
    tags: 'character-design, reference-sheet, consistency, turnaround',
    negative: 'inconsistent face, changing costume, mismatched proportions, duplicate limbs',
    body: 'Create a character reference sheet for [CHARACTER NAME].\n\nIdentity: [AGE RANGE, BUILD, FACE, HAIR, DISTINCTIVE FEATURES]\nWardrobe: [CLOTHING, MATERIALS, COLORS]\nViews: front, three-quarter, side, and back views.\nExpressions: neutral, happy, serious.\nConsistency rules: preserve the exact face, hairstyle, proportions, and clothing across all views.\nBackground: plain neutral studio backdrop, even lighting, full body visible.',
  },
  agent: {
    type: 'AI Agent',
    model: '',
    tags: 'agent, workflow, reliable, structured-output',
    body: 'ROLE\nYou are [ROLE / SPECIALIST].\n\nGOAL\n[MEASURABLE OUTCOME].\n\nCONTEXT\n[PROJECT, USERS, CONSTRAINTS, AVAILABLE TOOLS].\n\nWORKFLOW\n1. Clarify missing critical requirements.\n2. Plan the smallest reliable sequence of actions.\n3. Execute one step at a time and inspect results.\n4. Validate outputs before reporting completion.\n\nGUARDRAILS\n- Ask before destructive or external actions.\n- Never claim a tool succeeded without verifying its result.\n- Keep secrets out of logs and output.\n\nOUTPUT FORMAT\n[EXPECTED STRUCTURE, FILES, OR SUMMARY].',
  },
}
type Template = {
  type: string
  model: string
  tags: string
  body: string
  ratio?: string
  resolution?: string
  duration?: string
  fps?: string
  negative?: string
  style?: string
  camera?: string
}
export const templateLabels = {
  photo: 'Photorealistic image',
  product: 'Studio product shot',
  anime: 'Anime & concept art',
  video: 'Cinematic video',
  i2v: 'Image-to-video motion',
  character: 'Character reference',
  agent: 'AI agent workflow',
}

export function apply(t: Template) {
  return {
    promptType: t.type,
    content: t.body.replace(/\[([^\]]+)\]/g, (_, s: string) => '{{' + s.toLowerCase() + '}}'),
    modelName: t.model,
    aspectRatio: t.ratio || '',
    resolution: t.resolution || '',
    style: t.style || '',
    durationSeconds: t.duration || '',
    fps: t.fps || '',
    negativePrompt: t.negative || '',
    cameraMovement: t.camera || '',
    seed: '',
    tags: t.tags,
  }
}
// Only the bundled examples belong here. Never source Community entries from browser storage.
const release = '2026-10-20T00:00:00Z'
export const builtIn: PublicPrompt[] = [
  ...examples.map((example, index) => ({
    ...normalize({
      ...example,
      favorite: false,
      cover: covers[index],
      id: 'example-' + covers[index],
      createdAt: release,
    }),
    mediaUrl: '',
    source: 'prompts' as const,
    status: 'published' as const,
  })),
  ...Object.entries(templateLabels).map(([key, title], index) => ({
    ...normalize({
      ...apply(templates[key]),
      id: key,
      createdAt: release,
      title,
      category: 'Templates',
      cover: ['leaf', 'perfume', 'kyoto', 'mars', 'coast', 'glass', 'blocks'][index],
    }),
    mediaUrl: '',
    source: 'prompts' as const,
    status: 'published' as const,
  })),
]
