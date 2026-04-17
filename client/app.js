function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderSceneStructure(data) {
  const scenes = Array.isArray(data.scenes) ? data.scenes : [];
  const sceneItems = scenes
    .map((scene, index) => `
      <li class="rounded-xl bg-white/70 p-3">
        <div class="flex items-center justify-between gap-3">
          <span class="text-[10px] font-bold uppercase tracking-wider text-primary">Scene ${index + 1} · ${escapeHtml(scene.role || 'scene')}</span>
          <span class="text-[10px] font-semibold text-on-surface-variant">${escapeHtml(String(scene.clipDuration || ''))}s</span>
        </div>
        <p class="mt-1 text-sm text-on-surface">${escapeHtml(scene.overlayText || scene.headline || '')}</p>
        <p class="mt-2 text-xs leading-relaxed text-on-surface-variant">${escapeHtml(scene.visual || '')}</p>
      </li>
    `)
    .join('');

  return `
    <div class="space-y-3">
      <div class="rounded-xl bg-primary/5 p-4">
        <span class="text-[10px] font-bold uppercase tracking-wider text-primary">Hook</span>
        <p class="mt-1 text-sm text-on-surface">${escapeHtml(data.hook || 'AI hook pending')}</p>
      </div>
      <ul class="space-y-2">${sceneItems}</ul>
      <div class="rounded-xl bg-emerald-50 p-4">
        <span class="text-[10px] font-bold uppercase tracking-wider text-emerald-700">CTA</span>
        <p class="mt-1 text-sm text-emerald-900">Duration-aware reel pacing with AI-generated scene structure.</p>
      </div>
    </div>
  `;
}

function renderExplainability(data) {
  const explainability = Array.isArray(data.explainability) ? data.explainability : [];

  return explainability.map((item, index) => `
    <div class="rounded-xl border border-outline-variant/20 bg-surface-container-highest/60 p-4">
      <div class="flex items-center justify-between gap-3">
        <div>
          <p class="text-[10px] font-bold uppercase tracking-wider text-primary">Scene ${index + 1} · ${escapeHtml(item.focus || 'feature')}</p>
          <p class="mt-1 text-sm font-semibold text-on-surface">${escapeHtml(item.caption || '')}</p>
        </div>
        <div class="text-right">
          <p class="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">Confidence</p>
          <p class="text-sm font-bold text-on-surface">${Math.round((item.confidence || 0) * 100)}%</p>
        </div>
      </div>
      <p class="mt-3 text-sm leading-relaxed text-on-surface-variant">${escapeHtml(item.reason || '')}</p>
    </div>
  `).join('');
}

function renderPipelineStatus(data) {
  const providerLabel = data.motionProvider ? String(data.motionProvider).toUpperCase() : 'AI';
  const storyLabel = data.storyProvider === 'gemini'
    ? 'Gemini vision storyboard'
    : data.storyProvider === 'groq'
      ? 'Groq storytelling storyboard'
      : 'local fallback storyboard';
  const motionLabel = data.motionStatus === 'generated'
    ? `${providerLabel} cinematic scene clips generated successfully.`
    : data.motionStatus === 'fallback'
      ? `Cinematic scene generation used the assembly-safe path. ${escapeHtml(data.motionReason || '')}`
      : 'Cinematic assembly path ready.';

  const items = [
    `Story planning: ${storyLabel}`,
    `Image source: ${data.imageSource || 'user'}`,
    `Image captions: ${data.imageCaptionProvider || 'none'}`,
    `Voice: ${data.voiceProvider || 'none'}`,
    `Renderer: ${data.renderEngine || 'ffmpeg'}`,
    `Motion: ${motionLabel}`,
    `Duration: ${data.requestedDuration || data.actualDuration || '-'}s target / ${data.actualDuration || '-'}s output`
  ];

  return `
    <ul class="space-y-2">
      ${items.map(item => `<li class="rounded-xl bg-surface-container-highest/60 p-3">${item}</li>`).join('')}
    </ul>
  `;
}

function setLoadingState(isLoading) {
  const generateBtn = document.getElementById('generate-btn');
  const spinner = document.getElementById('spinner');
  const btnText = generateBtn.querySelector('span:last-of-type');

  generateBtn.disabled = isLoading;
  btnText.textContent = isLoading ? 'Generating Reel...' : 'Generate Reel';
  spinner.classList.toggle('hidden', !isLoading);
}

async function generate() {
  const title = document.getElementById('title').value.trim();
  const details = document.getElementById('details').value.trim();
  const audience = document.getElementById('audience').value;
  const tone = document.getElementById('tone').value;
  const motionMode = document.getElementById('motion-mode').value;
  const renderEngine = document.getElementById('render-engine').value;
  const duration = Number(document.getElementById('duration').value);
  const images = document.getElementById('image').value
    .split('\n')
    .map(url => url.trim())
    .filter(Boolean);

  const videoEl = document.getElementById('video');
  const placeholderImg = document.getElementById('placeholder-image');
  const placeholderOverlay = document.getElementById('placeholder-overlay');

  if (!title || images.length === 0) {
    alert('Please enter a product name and at least one public image URL.');
    return;
  }

  setLoadingState(true);
  videoEl.classList.add('hidden');
  placeholderImg?.classList.remove('hidden');
  placeholderOverlay?.classList.remove('hidden');

  try {
    const response = await fetch('/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, details, audience, tone, motionMode, renderEngine, duration, images })
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Failed to generate reel');
    }

    videoEl.src = data.video;
    videoEl.classList.remove('hidden');
    placeholderImg?.classList.add('hidden');
    placeholderOverlay?.classList.add('hidden');
    videoEl.play().catch(() => {});

    document.getElementById('structure-container').classList.remove('hidden');
    document.getElementById('description-container').classList.remove('hidden');
    document.getElementById('explainability-container').classList.remove('hidden');
    document.getElementById('pipeline-container').classList.remove('hidden');

    document.getElementById('structure-text').innerHTML = renderSceneStructure(data);

    const hashtags = Array.isArray(data.hashtags) && data.hashtags.length
      ? `<p class="text-sm font-semibold text-primary">${data.hashtags.map(escapeHtml).join(' ')}</p>`
      : '';

    document.getElementById('description-text').innerHTML = `
      <div class="space-y-4">
        <p class="font-bold text-lg text-on-surface">Hook: ${escapeHtml(data.hook || '')}</p>
        <p class="text-sm font-semibold text-primary">Requested ${escapeHtml(String(data.requestedDuration || duration))}s · Rendered ${escapeHtml(String(data.actualDuration || ''))}s</p>
        <p class="text-[0.95rem] leading-relaxed text-on-surface-variant">${escapeHtml(data.description || '')}</p>
        ${hashtags}
      </div>
    `;

    document.getElementById('overall-confidence').textContent = `Overall confidence ${Math.round((data.confidence || 0) * 100)}%`;
    document.getElementById('model-mode').textContent = data.storyProvider === 'gemini'
      ? 'Vision-guided mode'
      : data.storyProvider === 'groq'
        ? 'Groq storytelling mode'
        : 'Fallback AI mode';
    document.getElementById('explainability-text').innerHTML = renderExplainability(data);
    document.getElementById('renderer-badge').textContent = `Renderer ${data.renderEngine || 'ffmpeg'}`;
    const motionProvider = (data.motionProvider || 'AI').toUpperCase();
    document.getElementById('motion-badge').textContent = data.motionStatus === 'generated'
      ? `${motionProvider} scene clips active`
      : data.motionStatus === 'fallback'
        ? `${motionProvider} assembly-safe mode`
        : 'Cinematic motion ready';
    document.getElementById('pipeline-text').innerHTML = renderPipelineStatus(data);
  } catch (error) {
    alert(`Error: ${error.message}`);
    console.error(error);
  } finally {
    setLoadingState(false);
  }
}
