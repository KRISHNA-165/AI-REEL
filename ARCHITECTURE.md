# KineticReel Architecture

## Overview
KineticReel is a hybrid AI video-generation web app for short product reels. The frontend collects product details, the Express server keeps all API keys private, external AI services create assets and copy, and FFmpeg produces a reliable vertical MP4.

## Architecture Diagram
```mermaid
flowchart TD
    U["User"] --> UI["Frontend Dashboard<br/>client/index.html + client/app.js"]
    UI -->|POST /generate| API["Express Server<br/>server/index.js"]
    API --> Route["Generate Route<br/>server/routes/generate.js"]

    Route --> Stock["Image Source Resolver<br/>server/services/stock.js"]
    Stock -->|If image URLs provided| UserImages["Public Image URLs"]
    Stock -->|If no image URLs| Pexels["Pexels API<br/>Stock product visuals"]
    UserImages --> VideoSvc["Video Orchestrator<br/>server/services/video.js"]
    Pexels --> VideoSvc

    VideoSvc --> Download["Download Images"]
    Download --> Normalize["FFmpeg Normalize<br/>1080 x 1920 vertical frames"]

    VideoSvc --> AI["AI Storyboard + Voice<br/>server/services/ai.js"]
    AI --> HF["Hugging Face<br/>Image captions optional"]
    AI --> Groq["Groq<br/>Primary story planner"]
    AI --> Gemini["Gemini<br/>Fallback vision planner"]
    AI --> LocalCopy["Local fallback copy engine"]
    AI --> Eleven["ElevenLabs TTS<br/>Primary voice when allowed"]
    AI --> GoogleTTS["Google TTS<br/>Chunked fallback voice"]

    VideoSvc --> Motion["Premium Motion Service<br/>server/services/motion.js"]
    Motion -->|Premium mode only| Runway["Runway API<br/>Image-to-video clips"]
    Motion -->|Standard mode or failure| StaticMotion["FFmpeg pan/zoom motion"]

    Normalize --> Renderer["FFmpeg Renderer<br/>video + overlays + audio mix"]
    Runway --> Renderer
    StaticMotion --> Renderer
    Eleven --> Renderer
    GoogleTTS --> Renderer
    AI --> Metadata["Hook, captions, narration,<br/>explainability, hashtags"]
    Metadata --> Route

    Renderer --> MP4["Generated MP4<br/>server/temp/job-output.mp4"]
    MP4 --> Route
    Route -->|JSON response| UI
    UI --> Player["Video preview + pipeline status"]
```

## Request Flow
1. User enters product title, details, audience, tone, duration, and optional image URLs.
2. Frontend sends the request to `POST /generate`.
3. Server resolves images from user URLs or Pexels.
4. FFmpeg downloads and normalizes visuals for vertical reel output.
5. AI service creates storyboard scenes, small catchy captions, narration, hashtags, and explainability.
6. Voice is generated through ElevenLabs when available, otherwise Google TTS uses chunked long-text synthesis.
7. Standard mode uses FFmpeg pan/zoom; premium mode can request Runway clips.
8. FFmpeg mixes video, overlays, music, and voice into a final MP4.
9. Server returns the video URL and metadata to the frontend.

## Provider Roles
- `Pexels`: finds stock product visuals when users do not provide image URLs.
- `Groq`: primary storytelling and scene planning.
- `Hugging Face`: optional image captioning when the token has Inference Providers permission.
- `Gemini`: optional fallback vision storyboard planner.
- `ElevenLabs`: primary voice provider when the API key/account can use TTS.
- `Google TTS`: fallback voice provider, including chunked long narration for 30-second reels.
- `Runway`: optional premium image-to-video motion.
- `FFmpeg`: guaranteed renderer for images, video clips, overlays, music, and voice.

## Reliability Paths
- If image URLs are missing, the server tries Pexels.
- If Hugging Face fails, the storyboard still proceeds without image captions.
- If Groq or Gemini fails, local fallback copy keeps reel generation working.
- If ElevenLabs is blocked or unavailable, Google TTS generates voice.
- If Runway is not requested or fails, FFmpeg creates motion from still images.
