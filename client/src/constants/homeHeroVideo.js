// Homepage hero film (IDE-205). Uploaded to Cloudinary as
// devkofi/hero/devkofi-hero-final-60s (asset_id dc1aebce3463a2d888bd6201bafe1864).
const CLOUDINARY_VIDEO_BASE = "https://res.cloudinary.com/dlsiabgiw/video/upload";
const PUBLIC_ID = "devkofi/hero/devkofi-hero-final-60s";
const VERSION = "v1795916284";

export const homeHeroVideo = {
  src: `${CLOUDINARY_VIDEO_BASE}/${VERSION}/${PUBLIC_ID}.mp4`,
  // End-card frame ("Your business. Your AI workforce.") used as poster and static fallback.
  poster: `${CLOUDINARY_VIDEO_BASE}/so_57,q_auto/${VERSION}/${PUBLIC_ID}.jpg`,
  width: 1280,
  height: 720,
  label: "DevKofi autonomous AI factory film",
  summary:
    "A 60-second silent film showing how an orchestrator delegates business work to a team of AI agents that plan, build, review, fix and verify it before a person approves the release.",
  scenes: [
    "An orchestrator routes work across business apps and AI integration.",
    "You ask the agent workspace to prepare a customer portal.",
    "The right tools for the right work: intelligent delegation, agents working together, progress without micromanagement.",
    "Planning, implementation and verification complete in sequence.",
    "A review bot detects a validation issue; the agent applies a correction and reruns the checks.",
    "All checks pass, the correction is verified and the release is ready for your approval.",
    "DevKofi. Your business. Your AI workforce. Designed. Integrated. Tested. Verified.",
  ],
};
