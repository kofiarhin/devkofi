import { useEffect, useId, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Pause, Play } from "@phosphor-icons/react";
import { homeHeroVideo } from "../../constants/homeHeroVideo";

// Full-bleed, full-viewport homepage hero (IDE-208): the film only. Heading and
// film description stay available to assistive technology but are not shown.
const HomeVideoHero = ({ title }) => {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const videoRef = useRef(null);
  const titleId = useId();
  const summaryId = useId();
  // Optimistic: the film autoplays unless reduced motion is preferred. Real play/pause
  // events and a rejected play() keep this in sync.
  const [isPlaying, setIsPlaying] = useState(() => !prefersReducedMotion);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || hasError) return undefined;
    if (prefersReducedMotion) {
      video.pause();
      return undefined;
    }

    let cancelled = false;
    video.muted = true;
    Promise.resolve(video.play()).catch(() => {
      if (!cancelled) setIsPlaying(false);
    });

    return () => {
      cancelled = true;
    };
  }, [prefersReducedMotion, hasError]);

  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video) return;

    if (isPlaying) {
      video.pause();
      setIsPlaying(false);
      return;
    }

    video.muted = true;
    setIsPlaying(true);
    Promise.resolve(video.play()).catch(() => setIsPlaying(false));
  };

  return (
    <section className="home-hero" aria-labelledby={titleId}>
      <h1 id={titleId} className="site-visually-hidden">
        {title}
      </h1>
      <div id={summaryId} className="site-visually-hidden">
        <p>{homeHeroVideo.summary}</p>
        <ol>
          {homeHeroVideo.scenes.map((scene) => (
            <li key={scene}>{scene}</li>
          ))}
        </ol>
      </div>

      {hasError ? (
        <img
          className="home-hero__video"
          src={homeHeroVideo.poster}
          alt={homeHeroVideo.label}
          width={homeHeroVideo.width}
          height={homeHeroVideo.height}
          aria-describedby={summaryId}
        />
      ) : (
        <>
          <video
            ref={videoRef}
            className="home-hero__video"
            src={homeHeroVideo.src}
            poster={homeHeroVideo.poster}
            width={homeHeroVideo.width}
            height={homeHeroVideo.height}
            muted
            loop
            playsInline
            autoPlay={!prefersReducedMotion}
            preload={prefersReducedMotion ? "none" : "metadata"}
            aria-label={homeHeroVideo.label}
            aria-describedby={summaryId}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onError={() => setHasError(true)}
          />
          <button
            type="button"
            className="home-hero__toggle"
            onClick={togglePlayback}
            aria-label={isPlaying ? "Pause film" : "Play film"}
          >
            {isPlaying ? <Pause size={18} weight="fill" aria-hidden="true" /> : <Play size={18} weight="fill" aria-hidden="true" />}
          </button>
        </>
      )}
    </section>
  );
};

export default HomeVideoHero;
