const axios = require('axios');
const fs = require('fs');
const path = require('path');

const RUNWAY_API_BASE = 'https://api.dev.runwayml.com/v1';
const RUNWAY_API_VERSION = process.env.RUNWAY_API_VERSION || '2024-11-06';
const RUNWAY_MODEL = process.env.RUNWAY_MODEL || 'gen4.5';
const RUNWAY_RATIO = process.env.RUNWAY_RATIO || '720:1280';
const RUNWAY_DURATION_SECONDS = Number(process.env.RUNWAY_DURATION_SECONDS || 5);
const RUNWAY_POLL_INTERVAL_MS = 4000;
const RUNWAY_TIMEOUT_MS = 90000;

async function runwayRequest(endpoint, options = {}) {
  const apiKey = process.env.RUNWAY_API_KEY;
  if (!apiKey) {
    throw new Error('RUNWAY_API_KEY is not configured');
  }

  const response = await fetch(`${RUNWAY_API_BASE}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'X-Runway-Version': RUNWAY_API_VERSION,
      ...(options.headers || {})
    }
  });

  const text = await response.text();
  let payload = {};

  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { raw: text };
  }

  if (!response.ok) {
    const details = payload?.error || payload?.message || payload?.detail || payload;
    throw new Error(typeof details === 'string'
      ? details
      : JSON.stringify(details || { status: response.status }));
  }

  return payload;
}

async function pollRunwayTask(taskId) {
  const deadline = Date.now() + RUNWAY_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const task = await runwayRequest(`/tasks/${taskId}`, { method: 'GET', headers: { 'Content-Type': 'application/json' } });
    const status = String(task.status || '').toUpperCase();

    if (status === 'SUCCEEDED') {
      return task;
    }

    if (status === 'FAILED' || status === 'CANCELLED') {
      throw new Error(task.failure || task.message || `Runway task ${taskId} ended with status ${status}`);
    }

    await new Promise(resolve => setTimeout(resolve, RUNWAY_POLL_INTERVAL_MS));
  }

  throw new Error('Runway task timed out before completion');
}

async function downloadRunwayVideo(videoUrl, outputPath) {
  const response = await axios.get(videoUrl, {
    responseType: 'arraybuffer',
    timeout: 30000,
    maxRedirects: 5
  });

  fs.writeFileSync(outputPath, response.data);
  return outputPath;
}

async function generateSceneClip({ scene, imageUrl, tempDir, jobId }) {
  if (!imageUrl) {
    throw new Error(`No source image available for scene ${scene.sceneNumber}`);
  }

  const clipDuration = Math.max(2, Math.min(RUNWAY_DURATION_SECONDS, Math.round(scene.clipDuration || 3)));
  const requestBody = {
    model: RUNWAY_MODEL,
    promptImage: imageUrl,
    promptText: scene.prompt,
    ratio: RUNWAY_RATIO,
    duration: clipDuration
  };

  const createTask = await runwayRequest('/image_to_video', {
    method: 'POST',
    body: JSON.stringify(requestBody)
  });

  const task = await pollRunwayTask(createTask.id);
  const outputUrl = Array.isArray(task.output) ? task.output[0] : null;
  if (!outputUrl) {
    throw new Error(`Runway returned no output video URL for scene ${scene.sceneNumber}`);
  }

  const clipPath = path.join(tempDir, `${jobId}-scene-${scene.sceneNumber}.mp4`);
  await downloadRunwayVideo(outputUrl, clipPath);

  return {
    sceneNumber: scene.sceneNumber,
    clipPath,
    duration: clipDuration,
    taskId: createTask.id,
    provider: 'runway'
  };
}

async function generatePremiumClips({
  enabled,
  scenes,
  images,
  jobId,
  tempDir
}) {
  if (!enabled) {
    return { status: 'skipped', provider: 'none', clips: [], reason: 'Premium motion mode not requested.' };
  }

  if (!process.env.RUNWAY_API_KEY) {
    return { status: 'fallback', provider: 'runway', clips: [], reason: 'RUNWAY_API_KEY is not configured.' };
  }

  if (!Array.isArray(scenes) || scenes.length === 0) {
    return { status: 'fallback', provider: 'none', clips: [], reason: 'No scene plan available for premium motion.' };
  }

  if (!Array.isArray(images) || images.length === 0) {
    return { status: 'fallback', provider: 'none', clips: [], reason: 'No source images available for premium motion.' };
  }

  const clips = [];

  try {
    for (let index = 0; index < scenes.length; index += 1) {
      const scene = scenes[index];
      const imageUrl = images[index % images.length];
      const clip = await generateSceneClip({ scene, imageUrl, tempDir, jobId });
      clips.push(clip);
    }

    return {
      status: 'generated',
      provider: 'runway',
      clips,
      reason: null
    };
  } catch (error) {
    clips.forEach(clip => {
      if (clip.clipPath && fs.existsSync(clip.clipPath)) {
        fs.unlink(clip.clipPath, () => {});
      }
    });

    return {
      status: 'fallback',
      provider: 'runway',
      clips: [],
      reason: error.message || 'Runway scene generation failed.'
    };
  }
}

module.exports = { generatePremiumClips };
