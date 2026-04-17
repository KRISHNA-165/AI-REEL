const router = require('express').Router();
const { generateVideo } = require('../services/video');
const { resolveImageUrls } = require('../services/stock');

router.post('/', async (req, res) => {
  try {
    const { images, title, details, audience, tone, motionMode, renderEngine, duration } = req.body;
    
    if (!title) {
      return res.status(400).json({ error: 'Product title required' });
    }

    const resolved = await resolveImageUrls({ images, title, details });
    if (!resolved.images.length) {
      return res.status(400).json({
        error: 'Add at least one public image URL, or configure PEXELS_API_KEY so the server can find product visuals automatically.'
      });
    }

    const {
      outputName,
      description,
      hook,
      imageTaglines,
      narrationLines,
      explainability,
      hashtags,
      confidence,
      usedVisionModel,
      motionStatus,
      motionProvider,
      motionReason,
      renderEngine: actualRenderEngine,
      scenes,
      requestedDuration,
      actualDuration,
      imageSource,
      storyProvider,
      imageCaptionProvider,
      voiceProvider
    } = await generateVideo(
      resolved.images,
      title,
      details,
      audience,
      tone,
      motionMode,
      renderEngine,
      duration
    );

    res.json({
      video: `/temp/${outputName}?v=${Date.now()}`,
      description,
      hook,
      imageTaglines,
      narrationLines,
      scenes,
      requestedDuration,
      actualDuration,
      imageSource: imageSource || resolved.source,
      storyProvider,
      imageCaptionProvider,
      voiceProvider,
      explainability,
      hashtags,
      confidence,
      usedVisionModel,
      motionStatus,
      motionProvider,
      motionReason,
      renderEngine: actualRenderEngine
    });
  } catch (error) {
    console.error("Video Generation Error:", error);
    res.status(500).json({ error: error.message || 'Failed to generate video. Make sure the image URL is public and FFmpeg is installed.' });
  }
});

module.exports = router;
