# 2-Minute Demo Script

## Opening
“KineticReel helps small businesses turn product photos into explainable, ready-to-publish marketing reels. It is not just an API wrapper. It analyzes visuals, builds a storyboard, explains each creative choice, and renders the final video.”

## Problem
“Small businesses struggle to make engaging reels quickly. Existing tools either require editing skills or generate generic outputs without transparency.”

## Walkthrough
1. “Here I enter the product name, paste image URLs, choose the audience, and select a tone.”
2. “I can switch between Standard mode and Premium AI Motion mode. Premium mode selectively uses Runway for a hero clip, while the deterministic renderer still guarantees a full reel.”
3. “The AI creates a hook, scene-by-scene captions, hashtags, and a suggested caption.”
4. “On the right, you can see the final reel preview, plus the pipeline panel showing whether Runway or the fallback path was used.”
5. “Below that, the system explains why each image was used, what role it plays in the story, and the confidence score.”

## Why It Is Strong Technically
“We use a hybrid architecture. OpenAI handles image-aware storytelling and explainability, Runway is used selectively for premium motion, and FFmpeg handles deterministic low-cost rendering. This keeps costs down and avoids relying on any single model for the entire pipeline.”

## Performance + Cost
“The design is optimized for fast creative generation and inexpensive scaling. We make one optional vision call, use selective premium motion only where it adds value, and fall back safely when external model access is unavailable.”

## Closing
“This makes KineticReel a PoC-ready AI creative copilot for SMB marketing, with working UI, backend, explainability, and a production-minded architecture.”
