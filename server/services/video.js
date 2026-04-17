const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');
const ffmpeg = require('fluent-ffmpeg');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { generateCaptions } = require('./ai');
const { generatePremiumClips } = require('./motion');

ffmpeg.setFfmpegPath(ffmpegInstaller.path);

const TEMP_DIR = path.join(__dirname, '../temp');
const FPS = 30;
const TRANSITION_DURATION_SECONDS = 0.45;
const FRAME_SIZE = '1080x1920';
const FRAME_WIDTH = 1080;
const FRAME_HEIGHT = 1920;
const TITLE_FONT = '/System/Library/Fonts/Supplemental/Arial Bold.ttf';
const BODY_FONT = '/System/Library/Fonts/Helvetica.ttc';

function ensureTempDir() {
  fs.mkdirSync(TEMP_DIR, { recursive: true });
}

function cleanupFiles(filePaths) {
  filePaths.forEach(filePath => {
    if (filePath && fs.existsSync(filePath)) {
      fs.unlink(filePath, () => {});
    }
  });
}

function getExtension(contentType, sourceUrl) {
  const normalizedType = (contentType || '').toLowerCase();

  if (normalizedType.includes('png')) return '.png';
  if (normalizedType.includes('webp')) return '.webp';
  if (normalizedType.includes('jpeg') || normalizedType.includes('jpg')) return '.jpg';

  try {
    const parsedExtension = path.extname(new URL(sourceUrl).pathname);
    return parsedExtension || '.jpg';
  } catch {
    return '.jpg';
  }
}

function sanitizeDrawtext(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\\\'")
    .replace(/%/g, '\\%')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/,/g, '\\,')
    .replace(/\n/g, ' ');
}

function formatOverlayText(text, maxLineLength = 20, maxLines = 2) {
  const words = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

  if (words.length === 0) {
    return '';
  }

  const lines = [];
  let currentLine = '';

  words.forEach(word => {
    const nextLine = currentLine ? `${currentLine} ${word}` : word;
    if (nextLine.length <= maxLineLength) {
      currentLine = nextLine;
      return;
    }

    if (currentLine) {
      lines.push(currentLine);
    }
    currentLine = word;
  });

  if (currentLine) {
    lines.push(currentLine);
  }

  return sanitizeDrawtext(lines.slice(0, maxLines).join('\n'));
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function allocateExactSceneDurations(scenes, targetDuration) {
  const count = Array.isArray(scenes) ? scenes.length : 0;
  if (count === 0) {
    return [];
  }

  const transitionLoss = Math.max(0, count - 1) * TRANSITION_DURATION_SECONDS;
  const targetClipTotal = Number((targetDuration + transitionLoss).toFixed(2));
  const sourceDurations = scenes.map(scene => Math.max(0.5, Number(scene.clipDuration) || 0));
  const sourceTotal = sourceDurations.reduce((sum, value) => sum + value, 0) || count;
  const scaled = sourceDurations.map(value => Number(((value / sourceTotal) * targetClipTotal).toFixed(2)));
  const scaledTotal = Number(scaled.reduce((sum, value) => sum + value, 0).toFixed(2));
  const correction = Number((targetClipTotal - scaledTotal).toFixed(2));
  scaled[scaled.length - 1] = Number((scaled[scaled.length - 1] + correction).toFixed(2));

  return scenes.map((scene, index) => ({
    ...scene,
    clipDuration: scaled[index]
  }));
}

function runFfmpeg(command, outputPath) {
  return new Promise((resolve, reject) => {
    let fullStderr = '';
    command
      .on('stderr', std => { fullStderr += `${std}\n`; })
      .on('end', () => resolve(outputPath))
      .on('error', err => reject(new Error(`${err.message}\nFull STDERR:\n${fullStderr}`)))
      .save(outputPath);
  });
}

async function downloadImages(imageUrls, jobId) {
  ensureTempDir();

  const downloads = imageUrls.map(async (imageUrl, index) => {
    try {
      const response = await axios.get(imageUrl, {
        responseType: 'arraybuffer',
        timeout: 15000,
        headers: {
          'User-Agent': 'Mozilla/5.0 Codex Reel Generator'
        },
        maxRedirects: 5
      });

      const contentType = response.headers['content-type'] || '';
      if (!contentType.startsWith('image/')) {
        throw new Error(`URL did not return an image. Received ${contentType || 'unknown content type'}`);
      }

      const extension = getExtension(contentType, imageUrl);
      const outputPath = path.join(TEMP_DIR, `${jobId}-download-${index}${extension}`);
      fs.writeFileSync(outputPath, response.data);
      return outputPath;
    } catch (error) {
      throw new Error(`Image ${index + 1} could not be downloaded: ${error.message}`);
    }
  });

  return Promise.all(downloads);
}

async function normalizeImages(downloadedImages, jobId) {
  const preparedImages = [];

  for (let index = 0; index < downloadedImages.length; index += 1) {
    const sourcePath = downloadedImages[index];
    const outputPath = path.join(TEMP_DIR, `${jobId}-prepared-${index}.jpg`);

    try {
      await runFfmpeg(
        ffmpeg(sourcePath)
          .outputOptions(['-frames:v 1', '-pix_fmt yuv420p'])
          .videoFilters([
            `scale=${FRAME_SIZE}:force_original_aspect_ratio=increase`,
            `crop=${FRAME_WIDTH}:${FRAME_HEIGHT}`,
            'setsar=1'
          ]),
        outputPath
      );
      preparedImages.push(outputPath);
    } catch (error) {
      throw new Error(`Image ${index + 1} could not be prepared for video: ${error.message}`);
    }
  }

  return preparedImages;
}

function buildOverlayChain({ title, scene, durationSeconds }) {
  const caption = formatOverlayText(scene.overlayText || scene.headline || title, 18, 1);
  const fadeIn = Math.min(0.3, durationSeconds / 4);
  const fadeOutStart = Math.max(durationSeconds - 0.4, fadeIn + 0.5);
  const alphaExpr = `'if(lt(t,${fadeIn.toFixed(2)}),t/${fadeIn.toFixed(2)},if(lt(t,${fadeOutStart.toFixed(2)}),1,max(0,(${durationSeconds.toFixed(2)}-t)/0.4)))'`;

  return [
    'eq=contrast=1.08:brightness=0.03:saturation=1.15',
    'unsharp=5:5:0.7:3:3:0.2',
    `drawbox=x=0:y=0:w=${FRAME_WIDTH}:h=${FRAME_HEIGHT}:color=black@0.08:t=fill`,
    `drawbox=x=220:y=h-250:w=${FRAME_WIDTH - 440}:h=82:color=black@0.46:t=fill`,
    `drawtext=fontfile='${TITLE_FONT}':text='${caption}':fontcolor=white:fontsize=44:x=(w-text_w)/2:y=h-230:alpha=${alphaExpr}:shadowcolor=black@0.75:shadowx=0:shadowy=3`
  ].join(',');
}

function getMotionExpression(index, durationFrames) {
  const safeDuration = Math.max(durationFrames - 1, 1);

  if (index % 3 === 0) {
    return {
      zoom: "if(lte(on,1),1.12,min(zoom+0.0014,1.28))",
      x: `'(iw-iw/zoom)*on/${safeDuration}'`,
      y: 'ih/2-(ih/zoom/2)'
    };
  }

  if (index % 3 === 1) {
    return {
      zoom: "if(lte(on,1),1.18,max(1.04,zoom-0.0007))",
      x: `'(iw-iw/zoom)*(1-on/${safeDuration})'`,
      y: 'ih/2-(ih/zoom/2)'
    };
  }

  return {
    zoom: "if(lte(on,1),1.1,min(zoom+0.0012,1.24))",
    x: 'iw/2-(iw/zoom/2)',
    y: `'(ih-ih/zoom)*on/${safeDuration}'`
  };
}

function buildVideoFilter(segments, title) {
  const filterParts = [];
  const clipLabels = [];

  segments.forEach((segment, index) => {
    const durationFrames = Math.max(2, Math.round(segment.durationSeconds * FPS));
    const overlayChain = buildOverlayChain({
      title,
      scene: segment.scene,
      durationSeconds: segment.durationSeconds
    });

    if (segment.type === 'video') {
      filterParts.push(
        `[${index}:v]trim=duration=${segment.durationSeconds},setpts=PTS-STARTPTS,` +
        `fps=${FPS},scale=${FRAME_SIZE}:force_original_aspect_ratio=increase,` +
        `crop=${FRAME_WIDTH}:${FRAME_HEIGHT},setsar=1,format=yuv420p,${overlayChain}[clip${index}]`
      );
    } else {
      const motion = getMotionExpression(index, durationFrames);
      filterParts.push(
        `[${index}:v]zoompan=z='${motion.zoom}':x=${motion.x}:y=${motion.y}:d=${durationFrames}:s=${FRAME_SIZE}:fps=${FPS},` +
        `format=yuv420p,setsar=1,${overlayChain}[clip${index}]`
      );
    }

    clipLabels.push(`[clip${index}]`);
  });

  if (clipLabels.length === 1) {
    filterParts.push(`${clipLabels[0]}null[v]`);
    return filterParts;
  }

  let previousLabel = clipLabels[0];
  let elapsed = segments[0].durationSeconds;

  for (let index = 1; index < clipLabels.length; index += 1) {
    const offset = Math.max(0, elapsed - TRANSITION_DURATION_SECONDS);
    const transition = index % 3 === 0 ? 'smoothleft' : index % 2 === 0 ? 'fade' : 'smoothup';
    const outputLabel = index === clipLabels.length - 1 ? '[v]' : `[xf${index}]`;
    filterParts.push(
      `${previousLabel}${clipLabels[index]}xfade=transition=${transition}:` +
      `duration=${TRANSITION_DURATION_SECONDS}:offset=${offset.toFixed(2)}${outputLabel}`
    );
    elapsed += segments[index].durationSeconds - TRANSITION_DURATION_SECONDS;
    previousLabel = outputLabel;
  }

  return filterParts;
}

function buildAudioFilter(audioInputsStart, hasVoice) {
  const audioFilter = [];
  let bgmIndex = audioInputsStart;

  if (hasVoice) {
    bgmIndex = audioInputsStart + 1;
    audioFilter.push(`[${audioInputsStart}:a]aresample=44100:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo,loudnorm=I=-16:TP=-1.5:LRA=11,volume=1.45,apad[voice]`);
    audioFilter.push(`[${bgmIndex}:a]aresample=44100:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.04,aloop=loop=-1:size=2e+09[bgm]`);
    audioFilter.push('[voice][bgm]amix=inputs=2:duration=longest:dropout_transition=2[a]');
    return audioFilter;
  }

  audioFilter.push(`[${bgmIndex}:a]aresample=44100:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.22,aloop=loop=-1:size=2e+09[a]`);
  return audioFilter;
}

function mapScenesToSegments({ scenes, premiumMotion, preparedImages }) {
  if (premiumMotion.clips.length > 0) {
    return scenes.map((scene, index) => {
      const clip = premiumMotion.clips[index];
      return {
        type: 'video',
        path: clip.clipPath,
        scene,
        durationSeconds: Number(scene.clipDuration.toFixed(2))
      };
    });
  }

  return scenes.map((scene, index) => ({
    type: 'image',
    path: preparedImages[index % preparedImages.length],
    scene,
    durationSeconds: Number(scene.clipDuration.toFixed(2))
  }));
}

async function generateVideo(images, title, details, audience, tone, motionMode = 'standard', renderEngine = 'ffmpeg', requestedDuration = 15) {
  ensureTempDir();

  const jobId = `job-${Date.now()}`;
  const downloadedImages = await downloadImages(images, jobId);
  const preparedImages = await normalizeImages(downloadedImages, jobId);
  const {
    hook,
    description,
    imageTaglines,
    narrationLines,
    scenes,
    requestedDuration: normalizedDuration,
    actualDuration,
    explainability,
    voicePath,
    hashtags,
    confidence,
    usedVisionModel,
    storyProvider,
    imageCaptionProvider,
    voiceProvider
  } = await generateCaptions(
    title,
    details,
    preparedImages.length,
    jobId,
    images,
    audience,
    tone,
    requestedDuration
  );
  const exactScenes = allocateExactSceneDurations(scenes, normalizedDuration);

  const premiumMotion = await generatePremiumClips({
    enabled: motionMode === 'premium',
    scenes: exactScenes,
    images,
    jobId,
    tempDir: TEMP_DIR
  });

  return new Promise((resolve, reject) => {
    const outputName = `${jobId}-output.mp4`;
    const outputPath = path.join(TEMP_DIR, outputName);
    const musicPath = path.join(__dirname, '../assets/music.mp3');
    const command = ffmpeg();
    const segments = mapScenesToSegments({ scenes: exactScenes, premiumMotion, preparedImages });
    const finalDuration = Number((
      segments.reduce((sum, segment) => sum + segment.durationSeconds, 0) -
      (Math.max(segments.length - 1, 0) * TRANSITION_DURATION_SECONDS)
    ).toFixed(2));
    const cleanupTargets = [
      ...downloadedImages,
      ...preparedImages,
      ...(voicePath ? [voicePath] : []),
      ...premiumMotion.clips.map(clip => clip.clipPath)
    ];

    segments.forEach(segment => {
      command.input(segment.path);
    });

    const videoFilter = buildVideoFilter(segments, title);
    const audioInputsStart = segments.length;

    if (voicePath) {
      command.input(voicePath);
    }
    command.input(musicPath);

    const audioFilter = buildAudioFilter(audioInputsStart, Boolean(voicePath));

    let finalStderr = '';
    command
      .complexFilter([...videoFilter, ...audioFilter])
      .outputOptions([
        '-map [v]',
        '-map [a]',
        `-t ${finalDuration}`,
        `-r ${FPS}`,
        '-c:a aac',
        '-b:a 160k',
        '-pix_fmt yuv420p',
        '-movflags +faststart'
      ])
      .on('stderr', std => { finalStderr += `${std}\n`; })
      .save(outputPath)
      .on('end', () => {
        cleanupFiles(cleanupTargets);
        resolve({
          outputName,
          description,
          hook,
          imageTaglines,
          narrationLines,
          scenes: exactScenes,
          requestedDuration: normalizedDuration,
          actualDuration: finalDuration,
          explainability,
          hashtags,
          confidence,
          usedVisionModel,
          storyProvider,
          imageCaptionProvider,
          voiceProvider,
          motionStatus: premiumMotion.status,
          motionProvider: premiumMotion.provider,
          motionReason: premiumMotion.reason || null,
          renderEngine: renderEngine === 'remotion' ? 'ffmpeg-hybrid-fallback' : 'ffmpeg-hybrid'
        });
      })
      .on('error', error => {
        console.error(`FFMPEG generation failed: ${error.message}\nFull STDERR:\n${finalStderr}`);
        cleanupFiles(cleanupTargets);
        reject(error);
      });
  });
}

module.exports = { generateVideo };
