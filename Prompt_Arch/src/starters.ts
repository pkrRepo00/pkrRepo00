export const covers = [
  'arch',
  'glass',
  'mars',
  'wave',
  'perfume',
  'mist',
  'coast',
  'paper',
  'leaf',
  'blocks',
  'sound',
  'kyoto',
]
export const collections = ['Design', 'Writing', 'Development', 'Marketing', 'Research', 'Productivity']
export const examples = [
  {
    title: 'Mediterranean Minimalism',
    promptType: 'Image',
    category: 'Design',
    favorite: true,
    tags: ['architecture', 'minimal'],
    modelName: 'Midjourney',
    aspectRatio: '16:9',
    content:
      'A sunlit travertine arch framing the Mediterranean Sea, soft coastal haze and a single cypress. Shoot from the foot of the stone steps with a 35mm lens. Let a diagonal shadow divide the façade, keeping the stone texture crisp and the horizon perfectly level. Warm limestone, faded sky blue, and deep olive. No people or signage.',
  },
  {
    title: 'Brand Voice Architect',
    promptType: 'Text',
    category: 'Marketing',
    tags: ['branding', 'strategy'],
    content:
      'Act as a brand strategist. Develop a distinctive voice for {{brand}} that speaks directly to {{audience}}. Start with three defining traits and one quality to avoid. Show each trait in a product headline, a short welcome email and a support reply. End with a compact table of phrases to use and phrases to retire.',
  },
  {
    title: 'The Last Astronaut',
    promptType: 'Video',
    category: 'Design',
    favorite: true,
    tags: ['cinematic', 'sci-fi'],
    durationSeconds: '8',
    fps: '24',
    aspectRatio: '2.39:1',
    cameraMovement: 'Slow dolly forward',
    content:
      'A lone astronaut stands on the surface of Mars as a dust storm rolls across the horizon. Open wide with the low orange sun on the left. Move in behind the explorer as they slowly turn toward the ridge. Fine particles drift across the lens. Hold for two seconds on the silhouette as the sun fades into dust.',
  },
  {
    title: 'React Component Builder',
    promptType: 'Code',
    category: 'Development',
    tags: ['react', 'typescript'],
    content:
      'Build a reusable, accessible React component in TypeScript for {{component}}. Define a small typed props API and show a realistic usage example. Cover loading, disabled and error states. Use native HTML semantics and explain the keyboard behavior. Include tests for the primary interaction and an edge case.',
  },
  {
    title: 'Luxury Product Studio',
    promptType: 'Image',
    category: 'Marketing',
    favorite: true,
    tags: ['product', 'photography'],
    aspectRatio: '3:2',
    negativePrompt: 'Distorted glass, floating objects, watermarks, printed labels',
    content:
      'A minimalist perfume bottle resting on raw sandstone, bathed in warm afternoon light. Cast delicate botanical shadows across the pale peach backdrop. Photograph the product at eye level with an 85mm lens. Keep the glass edges sharp and preserve the amber refractions at the base.',
  },
  {
    title: 'Atmospheric Storyteller',
    promptType: 'Text',
    category: 'Writing',
    tags: ['fiction', 'storytelling'],
    content:
      'Write the opening scene of a quiet mystery set in a remote mountain village. Follow {{character}} along a familiar trail at dusk. Introduce a detail that has changed overnight. Build tension through sounds, textures and small gestures. Finish on a concrete image that calls the narrator’s memory into question. Keep it under 500 words.',
  },
  {
    title: 'Coastal Chase',
    promptType: 'Video',
    category: 'Design',
    tags: ['automotive', 'motion'],
    durationSeconds: '6',
    fps: '24',
    content:
      'Track a vintage white sports car rounding a bend along the coast at sunset. Keep the camera just above the road behind the car, matching its speed. Tail lights brighten as the driver brakes, ocean glints through the trees, and the camera eases out to reveal the coastline.',
  },
  {
    title: 'Headline Variations',
    promptType: 'Text',
    category: 'Writing',
    tags: ['copywriting', 'headlines'],
    content:
      'Write six headlines for {{offer}}. Use a different approach each time, including a concrete outcome, an unexpected question and a specific audience pain point. Cap each headline at eight words. Rank them for clarity, explain your top choice, and flag any claim that needs evidence.',
  },
  {
    title: 'Rainforest Macro',
    promptType: 'Image',
    category: 'Design',
    tags: ['nature', 'macro'],
    aspectRatio: '16:9',
    content:
      'Compose an extreme close-up of rain caught on a single pleated palm leaf. Place the central vein on a diagonal. Frame each drop against deep green shadow. Use a narrow beam of sunlight from the upper right and capture tiny reflections of the canopy.',
  },
  {
    title: 'Research Synthesizer',
    promptType: 'Research',
    category: 'Research',
    favorite: true,
    tags: ['analysis', 'insights'],
    content:
      'Compare the following sources on {{question}}. Separate observations, interpretations and open questions. Build a table showing each claim, its source, the evidence and any limitations. Call out contradictions and recommend the next piece of evidence to collect. Use only the supplied sources.\n\n{{sources}}',
  },
  {
    title: 'Deep Focus Soundscape',
    promptType: 'Audio',
    category: 'Productivity',
    tags: ['ambient', 'focus'],
    content:
      'Create a seamless ambient soundscape for a quiet work session. Layer soft room tone, distant rainfall against glass and a gentle breeze in the trees. Use a wide stereo field with gradual changes in intensity. Avoid vocals, melodies, sharp transients or identifiable conversations.',
  },
  {
    title: 'Kyoto After Dark',
    promptType: 'Image-to-Video',
    category: 'Design',
    tags: ['travel', 'rain'],
    durationSeconds: '5',
    cameraMovement: 'Locked-off',
    content:
      'Animate a rain-soaked Kyoto street from the supplied still. Make the lanterns sway gently in the wind and send ripples through their reflections. Keep the architecture fixed, preserve the deep indigo sky and warm red light, and return to the starting frame for a clean loop.',
  },
]
