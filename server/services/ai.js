const fs = require('fs');
const path = require('path');
const googleTTS = require('google-tts-api');

const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
const GROQ_API_BASE_URL = process.env.GROQ_API_BASE_URL || 'https://api.groq.com/openai/v1';
const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
const HUGGINGFACE_API_BASE_URL = process.env.HUGGINGFACE_API_BASE_URL || 'https://router.huggingface.co/hf-inference/models';
const HUGGINGFACE_IMAGE_CAPTION_MODEL = process.env.HUGGINGFACE_IMAGE_CAPTION_MODEL || 'Salesforce/blip-image-captioning-large';
const ELEVENLABS_API_BASE_URL = process.env.ELEVENLABS_API_BASE_URL || 'https://api.elevenlabs.io/v1';
const ELEVENLABS_VOICE_ID = process.env.ELEVENLABS_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb';
const ELEVENLABS_MODEL_ID = process.env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2';
const DURATION_SCENE_COUNT = {
  10: 3,
  15: 4,
  30: 6
};

function normalizeText(text) {
  return String(text || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/['"]/g, '')
    .trim();
}

function makeCatchyCaption(text, fallback = 'Must Have') {
  const cleaned = normalizeText(text || fallback).replace(/[^\w\s-]/g, '');
  const trailingFillers = new Set(['a', 'an', 'and', 'for', 'of', 'the', 'to', 'your']);
  const words = [];

  for (const word of cleaned.split(/\s+/).filter(Boolean)) {
    const normalizedWord = word.toLowerCase();
    if (!words.some(existing => existing.toLowerCase() === normalizedWord)) {
      words.push(word);
    }
    if (words.length === 2) {
      break;
    }
  }

  while (words.length > 1 && trailingFillers.has(words[words.length - 1].toLowerCase())) {
    words.pop();
  }

  return words.join(' ') || fallback;
}

function buildHashtags(title, audience, tone) {
  const tokens = [title, audience, tone, 'SmallBusiness', 'ReelMarketing']
    .map(value => normalizeText(value).replace(/[^a-zA-Z0-9 ]/g, ''))
    .flatMap(value => value.split(/\s+/))
    .filter(Boolean)
    .slice(0, 5);

  return Array.from(new Set(tokens.map(token => `#${token}`)));
}

function getDurationPlan(requestedDuration) {
  const normalizedDuration = DURATION_SCENE_COUNT[Number(requestedDuration)] ? Number(requestedDuration) : 15;
  const sceneCount = DURATION_SCENE_COUNT[normalizedDuration];
  const clipDuration = Number((normalizedDuration / sceneCount).toFixed(2));

  return {
    requestedDuration: normalizedDuration,
    sceneCount,
    clipDuration
  };
}

function getVoiceoverPlan(requestedDuration) {
  const duration = DURATION_SCENE_COUNT[Number(requestedDuration)] ? Number(requestedDuration) : 15;
  if (duration === 30) {
    return { minWords: 95, maxWords: 120, lineCount: 12 };
  }
  if (duration === 10) {
    return { minWords: 24, maxWords: 34, lineCount: 4 };
  }
  return { minWords: 38, maxWords: 52, lineCount: 6 };
}

function countWords(lines) {
  return lines
    .join(' ')
    .split(/\s+/)
    .filter(Boolean)
    .length;
}

function ensureNarrationLines(lines, input) {
  const plan = getVoiceoverPlan(input.requestedDuration);
  const title = normalizeText(input.title) || 'this product';
  const details = normalizeText(input.details);
  const audience = normalizeText(input.audience) || 'you';
  const tone = normalizeText(input.tone) || 'premium';
  const baseLines = Array.isArray(lines) ? lines.map(normalizeText).filter(Boolean) : [];
  const addOns = [
    `Meet ${title}, made to grab attention from the first second.`,
    details ? `You get ${details}, packed into a cleaner everyday experience.` : `It feels ${tone}, practical, and ready for everyday use.`,
    `For ${audience}, it keeps the moment simple, sharp, and easy to love.`,
    `The look is polished, the story is clear, and the value is instant.`,
    `Every detail is built to make people pause, notice, and remember.`,
    `From the first look to the final moment, it keeps the message moving.`,
    `It is made for busy days, quick decisions, and people who want better without extra effort.`,
    `Show it once, say it clearly, and let the product do the rest.`,
    `If you want something that feels like an upgrade, this is the one.`,
    `Bring ${title} into your day and feel the difference right away.`,
    `Message now, ask for details, and make it yours today.`
  ];

  const expanded = [...baseLines];
  for (const line of addOns) {
    if (countWords(expanded) >= plan.minWords && expanded.length >= plan.lineCount) {
      break;
    }
    expanded.push(line);
  }

  return expanded.slice(0, Math.max(plan.lineCount, expanded.length));
}

function buildScenePrompt({ title, details, audience, tone, scene, clipDuration }) {
  const safeTitle = normalizeText(title || 'product');
  const safeDetails = normalizeText(details || '');
  const safeAudience = normalizeText(audience || 'general shoppers');
  const safeTone = normalizeText(tone || 'premium');
  const visualFocus = normalizeText(scene.visual || scene.headline || scene.overlayText || safeTitle);
  const cameraMove = normalizeText(scene.cameraMove || 'smooth cinematic dolly and subtle parallax');

  return [
    `Cinematic vertical product advertisement shot of ${safeTitle}.`,
    `Scene goal: ${scene.role}.`,
    `Visible focus: ${visualFocus}.`,
    `Audience: ${safeAudience}.`,
    `Tone: ${safeTone}.`,
    safeDetails ? `Product context: ${safeDetails}.` : '',
    `Camera direction: ${cameraMove}.`,
    `Create a ${clipDuration}-second premium marketing clip for a social reel.`,
    'Luxury lighting, realistic textures, polished commercial styling, smooth motion, 4K look, vertical video.',
    'Keep the product recognizable and avoid surreal transformations.'
  ].filter(Boolean).join(' ');
}

function buildSceneRoles(sceneCount) {
  if (sceneCount === 3) {
    return ['Hook', 'Feature', 'CTA'];
  }

  if (sceneCount === 4) {
    return ['Hook', 'Feature', 'Feature', 'CTA'];
  }

  return ['Hook', 'Feature', 'Feature', 'Feature', 'Feature', 'CTA'];
}

function buildFallbackStoryboard({ title, details, audience, tone, imageCount, requestedDuration }) {
  const cleanedTitle = normalizeText(title);
  const cleanedDetails = normalizeText(details);
  const cleanedAudience = normalizeText(audience) || 'modern shoppers';
  const cleanedTone = normalizeText(tone) || 'premium';
  const durationPlan = getDurationPlan(requestedDuration);
  const voiceoverPlan = getVoiceoverPlan(requestedDuration);
  const detailWords = cleanedDetails
    .split(/[^a-zA-Z0-9]+/)
    .map(word => word.trim())
    .filter(word => word.length > 4);

  const highlight = detailWords[0] || 'premium design';
  const extra = detailWords[1] || 'everyday comfort';

  const hooks = [
    `${cleanedTitle} is the scroll-stopper for ${cleanedAudience}`,
    `Wait till you see ${cleanedTitle} in action`,
    `${cleanedTone} energy. ${cleanedTitle} impact.`,
    `Why ${cleanedAudience} keep choosing ${cleanedTitle}`
  ];

  const imageTaglines = Array.from({ length: imageCount }, (_, index) => {
    const templates = [
      `Stop scrolling`,
      `Looks premium`,
      makeCatchyCaption(highlight, 'Top pick'),
      `Made to pop`,
      `For ${cleanedAudience}`,
      `Instant upgrade`,
      `Clean details`,
      `Worth watching`
    ];

    return makeCatchyCaption(templates[index % templates.length]);
  });

  const explainability = imageTaglines.map((tagline, index) => ({
    imageIndex: index,
    confidence: Number((0.72 + (index % 3) * 0.07).toFixed(2)),
    reason: index === 0
      ? 'Used as the opener because it likely gives the clearest first impression of the product.'
      : 'Selected to maintain feature progression and keep the reel visually varied.',
    focus: index === 0 ? 'hook' : index === imageTaglines.length - 1 ? 'cta' : 'feature',
    caption: tagline
  }));

  const roles = buildSceneRoles(durationPlan.sceneCount);
  const scenes = Array.from({ length: durationPlan.sceneCount }, (_, index) => {
    const role = roles[index];
    const overlayText = index === 0
      ? hooks[0]
      : role === 'CTA'
        ? `Upgrade to ${cleanedTitle} today`
        : imageTaglines[index % Math.max(imageTaglines.length, 1)] || `${cleanedTitle} feature highlight`;
    const scene = {
      sceneNumber: index + 1,
      role,
      headline: overlayText,
      overlayText: makeCatchyCaption(overlayText),
      visual: role === 'CTA'
        ? `${cleanedTitle} in a premium lifestyle setting with a strong final offer frame`
        : `${cleanedTitle} highlighting ${detailWords[index % Math.max(detailWords.length, 1)] || 'its premium design'}`,
      cameraMove: index === 0
        ? 'hero reveal with cinematic push-in'
        : role === 'CTA'
          ? 'slow dramatic push with premium end-frame composition'
          : 'smooth orbit shot with premium product emphasis',
      clipDuration: durationPlan.clipDuration
    };

    return {
      ...scene,
      prompt: buildScenePrompt({
        title: cleanedTitle,
        details: cleanedDetails,
        audience: cleanedAudience,
        tone: cleanedTone,
        scene,
        clipDuration: scene.clipDuration
      })
    };
  });

  return {
    hook: hooks[Math.floor(Math.random() * hooks.length)],
    description: cleanedDetails
      ? `${cleanedTitle} is positioned for ${cleanedAudience} with a ${cleanedTone} tone. ${cleanedDetails} This reel highlights visible product strengths and ends with a clear CTA.`
      : `${cleanedTitle} is positioned for ${cleanedAudience} with a ${cleanedTone} tone. This reel is built to feel sharper, faster, and more visually magnetic from the first second.`,
    imageTaglines,
    narrationLines: ensureNarrationLines([
      `${cleanedTitle} is here.`,
      ...scenes.map(scene => scene.overlayText),
      cleanedDetails || `Designed for ${cleanedAudience} who want quality and standout style.`,
      `Message now to get ${cleanedTitle}.`
    ], { title: cleanedTitle, details: cleanedDetails, audience: cleanedAudience, tone: cleanedTone, requestedDuration }),
    scenes,
    requestedDuration: durationPlan.requestedDuration,
    actualDuration: Number((durationPlan.sceneCount * durationPlan.clipDuration).toFixed(2)),
    explainability,
    hashtags: buildHashtags(cleanedTitle, cleanedAudience, cleanedTone),
    confidence: Number((explainability.reduce((sum, item) => sum + item.confidence, 0) / explainability.length || 0.75).toFixed(2))
  };
}

async function safeJsonResponse(response) {
  const text = await response.text();

  if (!response.ok) {
    throw new Error(text || `AI request failed with status ${response.status}`);
  }

  return JSON.parse(text);
}

function getGroqApiKey() {
  return process.env.GROQ_API_KEY || process.env.GROK_API_KEY;
}

function getHuggingFaceApiKey() {
  return process.env.HUGGINGFACE_API_KEY || process.env.HF_API_KEY;
}

function getElevenLabsApiKey() {
  return process.env.ELEVENLABS_API_KEY || process.env.ELEVEN_LABS_API_KEY;
}

function extractOutputText(payload) {
  const texts = [];

  for (const candidate of payload.candidates || []) {
    for (const part of candidate.content?.parts || []) {
      if (typeof part.text === 'string' && part.text.trim()) {
        texts.push(part.text);
      }
    }
  }

  return texts.join('\n').trim();
}

function tryParseJsonBlock(text) {
  if (!text) return null;

  const fenced = text.match(/```json\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;

  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
  }

  return null;
}

async function captionImageWithHuggingFace(imageUrl) {
  const apiKey = getHuggingFaceApiKey();
  if (!apiKey || !imageUrl) {
    return null;
  }

  const imageResponse = await fetch(imageUrl);
  if (!imageResponse.ok) {
    throw new Error(`Image download failed with status ${imageResponse.status} for Hugging Face captioning`);
  }

  const contentType = imageResponse.headers.get('content-type') || 'image/jpeg';
  const buffer = Buffer.from(await imageResponse.arrayBuffer());
  const modelPath = encodeURIComponent(HUGGINGFACE_IMAGE_CAPTION_MODEL).replace(/%2F/g, '/');
  const response = await fetch(`${HUGGINGFACE_API_BASE_URL}/${modelPath}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': contentType,
      Accept: 'application/json'
    },
    body: buffer
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.error || payload?.message || `Hugging Face request failed with status ${response.status}`;
    throw new Error(message);
  }

  if (Array.isArray(payload)) {
    return normalizeText(payload[0]?.generated_text || payload[0]?.caption || payload[0]?.label);
  }

  return normalizeText(payload.generated_text || payload.caption || payload.label);
}

async function generateImageCaptions(imageUrls) {
  if (!getHuggingFaceApiKey() || !Array.isArray(imageUrls) || imageUrls.length === 0) {
    return [];
  }

  const captions = await Promise.all(
    imageUrls.map(async (imageUrl, index) => {
      try {
        const caption = await captionImageWithHuggingFace(imageUrl);
        return caption ? { imageIndex: index, caption } : null;
      } catch (error) {
        console.error('Hugging Face image captioning failed:', error.message || error);
        return null;
      }
    })
  );

  return captions.filter(Boolean);
}

function normalizeExplainability(explainability, imageTaglines) {
  const list = Array.isArray(explainability) ? explainability : [];

  return imageTaglines.map((caption, index) => {
    const item = list[index] || {};
    const confidence = Number(item.confidence);

    return {
      imageIndex: index,
      caption,
      focus: normalizeText(item.focus) || (index === 0 ? 'hook' : 'feature'),
      reason: normalizeText(item.reason) || 'Selected to support the reel storyline and keep the pacing balanced.',
      confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0.74
    };
  });
}

function normalizeScenes(scenesSource, fallback, input) {
  const durationPlan = getDurationPlan(input.requestedDuration);
  const expectedSceneCount = durationPlan.sceneCount;

  return Array.from({ length: expectedSceneCount }, (_, index) => {
    const fallbackScene = fallback.scenes[index] || fallback.scenes[fallback.scenes.length - 1];
    const candidate = Array.isArray(scenesSource) ? (scenesSource[index] || fallbackScene) : fallbackScene;
    const role = normalizeText(candidate.role) || fallbackScene.role;
    const overlayText = makeCatchyCaption(candidate.overlayText || candidate.headline || fallbackScene.overlayText);
    const headline = normalizeText(candidate.headline || candidate.overlayText) || overlayText;
    const visual = normalizeText(candidate.visual) || fallbackScene.visual;
    const cameraMove = normalizeText(candidate.cameraMove) || fallbackScene.cameraMove;
    const clipDuration = Number(candidate.clipDuration);
    const scene = {
      sceneNumber: index + 1,
      role,
      headline,
      overlayText,
      visual,
      cameraMove,
      clipDuration: Number.isFinite(clipDuration) ? clipDuration : durationPlan.clipDuration
    };

    return {
      ...scene,
      prompt: normalizeText(candidate.prompt) || buildScenePrompt({
        title: input.title,
        details: input.details,
        audience: input.audience,
        tone: input.tone,
        scene,
        clipDuration: scene.clipDuration
      })
    };
  });
}

function normalizeStoryboard(storyboard, input) {
  const fallback = buildFallbackStoryboard(input);
  const merged = { ...fallback, ...(storyboard || {}) };

  const imageTaglines = Array.from({ length: input.imageCount }, (_, index) =>
    makeCatchyCaption((merged.imageTaglines || [])[index] || fallback.imageTaglines[index] || `Feature highlight ${index + 1}`)
  );

  const sourceNarrationLines = Array.isArray(merged.narrationLines)
    ? merged.narrationLines.map(normalizeText).filter(Boolean)
    : fallback.narrationLines;
  const narrationLines = ensureNarrationLines(
    sourceNarrationLines.length ? sourceNarrationLines : fallback.narrationLines,
    input
  );

  const explainability = normalizeExplainability(merged.explainability, imageTaglines);
  const confidence = Number(merged.confidence);
  const requestedDuration = DURATION_SCENE_COUNT[Number(merged.requestedDuration)]
    ? Number(merged.requestedDuration)
    : fallback.requestedDuration;
  const scenes = normalizeScenes(merged.scenes, fallback, { ...input, requestedDuration });
  const actualDuration = Number(merged.actualDuration);

  return {
    hook: normalizeText(merged.hook) || fallback.hook,
    description: normalizeText(merged.description) || fallback.description,
    imageTaglines,
    narrationLines,
    scenes,
    requestedDuration,
    actualDuration: Number.isFinite(actualDuration)
      ? actualDuration
      : Number(scenes.reduce((sum, scene) => sum + scene.clipDuration, 0).toFixed(2)),
    explainability,
    hashtags: Array.isArray(merged.hashtags) && merged.hashtags.length ? merged.hashtags : fallback.hashtags,
    confidence: Number.isFinite(confidence)
      ? Math.max(0, Math.min(1, confidence))
      : Number((explainability.reduce((sum, item) => sum + item.confidence, 0) / explainability.length || fallback.confidence).toFixed(2))
  };
}

async function generateVisionStoryboard({ title, details, audience, tone, imageUrls, requestedDuration }) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return null;
  }

  const durationPlan = getDurationPlan(requestedDuration);
  const voiceoverPlan = getVoiceoverPlan(requestedDuration);

  const prompt = [
    'You are creating an explainable short-form marketing reel storyboard from product images.',
    'Return JSON only.',
    'Respond with this exact JSON shape:',
    '{',
    '  "hook": "string",',
    '  "description": "string",',
    '  "imageTaglines": ["string"],',
    '  "narrationLines": ["string"],',
    '  "requestedDuration": 15,',
    '  "actualDuration": 15.0,',
    '  "scenes": [{"sceneNumber":1,"role":"Hook","headline":"string","overlayText":"string","visual":"string","cameraMove":"string","clipDuration":3.5,"prompt":"string"}],',
    '  "hashtags": ["string"],',
    '  "confidence": 0.0,',
    '  "explainability": [{"imageIndex":0,"caption":"string","focus":"string","reason":"string","confidence":0.0}]',
    '}',
    `Product title: ${normalizeText(title)}`,
    `Product details: ${normalizeText(details) || 'None provided.'}`,
    `Audience: ${normalizeText(audience) || 'General shoppers'}`,
    `Tone: ${normalizeText(tone) || 'Premium'}`,
    `Requested duration: ${durationPlan.requestedDuration} seconds`,
    `Required scene count: ${durationPlan.sceneCount}`,
    `Target clip duration per scene: ${durationPlan.clipDuration} seconds`,
    `Voiceover target: ${voiceoverPlan.lineCount} narrationLines and ${voiceoverPlan.minWords}-${voiceoverPlan.maxWords} total words.`,
    `Number of images: ${imageUrls.length}`,
    'Requirements:',
    '- Create one tagline per image in order.',
    '- Make the copy punchy, modern, premium, and ad-ready.',
    '- Create the exact requested number of scenes.',
    '- Scene roles should progress from hook to features to CTA.',
    '- Each scene prompt must be suitable for Runway or Higgsfield clip generation.',
    '- Include explainability for every image.',
    '- Confidence should be between 0 and 1.',
    '- Use the audience and tone to shape the storyboard.',
    '- Every overlayText and imageTagline must be 1 to 2 words only.',
    '- Make overlayText punchy, catchy, and readable on a small phone screen.',
    '- Do not write full sentences for overlayText.',
    '- The first hook must feel like a scroll-stopping Instagram reel opener.',
    '- Avoid generic phrases like high quality, best product, or discover now unless visually justified.'
  ].join('\n');

  const imageParts = await Promise.all(
    imageUrls.map(async imageUrl => {
      const imageResponse = await fetch(imageUrl);
      if (!imageResponse.ok) {
        throw new Error(`Image download failed with status ${imageResponse.status} for ${imageUrl}`);
      }

      const contentType = imageResponse.headers.get('content-type') || 'image/jpeg';
      const buffer = Buffer.from(await imageResponse.arrayBuffer());

      return {
        inlineData: {
          mimeType: contentType,
          data: buffer.toString('base64')
        }
      };
    })
  );

  const response = await fetch(`${GEMINI_API_BASE_URL}/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      contents: [{
        role: 'user',
        parts: [
          { text: prompt },
          ...imageParts
        ]
      }],
      generationConfig: {
        temperature: 0.7
      }
    })
  });

  const payload = await safeJsonResponse(response);
  return tryParseJsonBlock(extractOutputText(payload));
}

async function generateGroqStoryboard({ title, details, audience, tone, imageUrls, requestedDuration, imageCaptions = [] }) {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    return null;
  }

  const durationPlan = getDurationPlan(requestedDuration);
  const voiceoverPlan = getVoiceoverPlan(requestedDuration);
  const captionLines = imageCaptions.length
    ? imageCaptions.map(item => `Image ${item.imageIndex + 1}: ${item.caption}`).join('\n')
    : imageUrls.map((_, index) => `Image ${index + 1}: Use as a product visual in sequence.`).join('\n');

  const prompt = [
    'Create a short-form marketing reel storyboard.',
    'Return JSON only, with no markdown.',
    'Use this exact JSON shape:',
    '{"hook":"string","description":"string","imageTaglines":["string"],"narrationLines":["string"],"requestedDuration":15,"actualDuration":15.0,"scenes":[{"sceneNumber":1,"role":"Hook","headline":"string","overlayText":"string","visual":"string","cameraMove":"string","clipDuration":3.5,"prompt":"string"}],"hashtags":["string"],"confidence":0.0,"explainability":[{"imageIndex":0,"caption":"string","focus":"string","reason":"string","confidence":0.0}]}',
    `Product title: ${normalizeText(title)}`,
    `Product details: ${normalizeText(details) || 'None provided.'}`,
    `Audience: ${normalizeText(audience) || 'General shoppers'}`,
    `Tone: ${normalizeText(tone) || 'Premium'}`,
    `Requested duration: ${durationPlan.requestedDuration} seconds`,
    `Required scene count: ${durationPlan.sceneCount}`,
    `Target clip duration per scene: ${durationPlan.clipDuration} seconds`,
    `Voiceover target: ${voiceoverPlan.lineCount} narrationLines and ${voiceoverPlan.minWords}-${voiceoverPlan.maxWords} total words.`,
    `Number of images: ${imageUrls.length}`,
    'Image notes:',
    captionLines || 'No image notes available.',
    'Requirements:',
    '- Create one tagline and one explainability item per image.',
    '- Create the exact requested number of scenes.',
    '- Every overlayText and imageTagline must be 1 to 2 words only.',
    '- Make overlayText punchy, catchy, and readable on a small phone screen.',
    '- Do not write full sentences for overlayText.',
    '- Make narrationLines sound like a continuous spoken ad voiceover.',
    '- For 30-second reels, narrationLines must include more dialogue with benefits, product feel, audience fit, and a CTA.',
    '- Do not make narrationLines too short; match the voiceover target.',
    '- Each scene prompt must be suitable for image-to-video generation.',
    '- Confidence should be between 0 and 1.'
  ].join('\n');

  const response = await fetch(`${GROQ_API_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages: [
        {
          role: 'system',
          content: 'You write concise, high-converting ad storyboards and respond with valid JSON only.'
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      temperature: 0.5
    })
  });

  const payload = await safeJsonResponse(response);
  const text = payload?.choices?.[0]?.message?.content || '';
  return tryParseJsonBlock(text);
}

async function synthesizeVoice(narrationLines, jobId) {
  const voiceText = narrationLines.map(normalizeText).filter(Boolean).join('. ');
  if (!voiceText) {
    return { voicePath: null, provider: 'none' };
  }

  const elevenLabsApiKey = getElevenLabsApiKey();
  if (elevenLabsApiKey) {
    try {
      const response = await fetch(`${ELEVENLABS_API_BASE_URL}/text-to-speech/${ELEVENLABS_VOICE_ID}`, {
        method: 'POST',
        headers: {
          'xi-api-key': elevenLabsApiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg'
        },
        body: JSON.stringify({
          text: voiceText,
          model_id: ELEVENLABS_MODEL_ID,
          voice_settings: {
            stability: 0.45,
            similarity_boost: 0.75,
            style: 0.35,
            use_speaker_boost: true
          }
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || `ElevenLabs request failed with status ${response.status}`);
      }

      const buffer = Buffer.from(await response.arrayBuffer());
      const voicePath = path.join(__dirname, `../temp/${jobId}_voice.mp3`);
      fs.writeFileSync(voicePath, buffer);
      return { voicePath, provider: 'elevenlabs' };
    } catch (error) {
      console.error('ElevenLabs TTS Generation Error:', error.message || error);
    }
  }

  try {
    const voicePath = path.join(__dirname, `../temp/${jobId}_voice.mp3`);

    if (voiceText.length > 180) {
      const chunks = await googleTTS.getAllAudioBase64(voiceText, {
        lang: 'en',
        slow: false,
        host: 'https://translate.google.com',
        splitPunct: ',.?!'
      });
      const buffers = chunks.map(chunk => Buffer.from(chunk.base64, 'base64'));
      fs.writeFileSync(voicePath, Buffer.concat(buffers));
      return { voicePath, provider: 'google-tts' };
    }

    const url = googleTTS.getAudioUrl(voiceText, {
      lang: 'en',
      slow: false,
      host: 'https://translate.google.com'
    });
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`TTS request failed with status ${response.status}`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    fs.writeFileSync(voicePath, buffer);
    return { voicePath, provider: 'google-tts' };
  } catch (error) {
    console.error('TTS Generation Error:', error.message || error);
    return { voicePath: null, provider: 'none' };
  }
}

async function generateCaptions(title, details, imageCount, jobId = 'default', imageUrls = [], audience = '', tone = '', requestedDuration = 15) {
  const input = { title, details, audience, tone, imageCount, imageUrls, requestedDuration };
  const imageCaptions = getGroqApiKey() ? await generateImageCaptions(imageUrls) : [];
  const groqStoryboard = await generateGroqStoryboard({
    ...input,
    imageCaptions
  }).catch(error => {
    console.error('Groq storyboard generation failed:', error.message || error);
    return null;
  });
  const visionStoryboard = groqStoryboard || imageUrls.length === 0
    ? null
    : await generateVisionStoryboard(input).catch(error => {
        console.error('Vision storyboard generation failed:', error.message || error);
        return null;
      });

  const storyboard = normalizeStoryboard(groqStoryboard || visionStoryboard, input);
  const voice = await synthesizeVoice(storyboard.narrationLines, jobId);

  return {
    hook: storyboard.hook,
    description: storyboard.description,
    imageTaglines: storyboard.imageTaglines,
    narrationLines: storyboard.narrationLines,
    scenes: storyboard.scenes,
    requestedDuration: storyboard.requestedDuration,
    actualDuration: storyboard.actualDuration,
    explainability: storyboard.explainability,
    hashtags: storyboard.hashtags,
    confidence: storyboard.confidence,
    voicePath: voice.voicePath,
    usedVisionModel: Boolean(visionStoryboard),
    storyProvider: visionStoryboard ? 'gemini' : groqStoryboard ? 'groq' : 'fallback',
    imageCaptionProvider: imageCaptions.length ? 'huggingface' : 'none',
    voiceProvider: voice.provider
  };
}

module.exports = { generateCaptions, getDurationPlan };
