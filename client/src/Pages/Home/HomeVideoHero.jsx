import { useEffect, useId, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Pause, Play } from "@phosphor-icons/react";
import { Reveal } from "../../components/Site/Site";
import { homeHeroVideo } from "../../constants/homeHeroVideo";

const HeroFilm = () => {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const videoRef = useRef(null);
  const summaryId = useId();
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || prefersReducedMotion || hasError) return undefined;

    let cancelled = false;
    video.muted = true;
    Promise.resolve(video.play())
      .then(() => {
        if (!cancelled) setIsPlaying(true);
      })
      .catch(() => {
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
    <figure className="home-film">
      <div className="home-film__frame">
        {hasError ? (
          <div className="home-film__fallback" role="note">
            <p className="home-film__fallback-brand">
              Dev<span>Kofi</span>
            </p>
            <p className="home-film__fallback-tagline">Your business. Your AI workforce.</p>
            <p className="home-film__fallback-note">The film couldn&apos;t load. Here&apos;s what it shows below.</p>
          </div>
        ) : (
          <video
            ref={videoRef}
            className="home-film__video"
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
        )}
      </div>
      <figcaption className="home-film__caption">
        <div className="home-film__bar">
          <span className="home-film__badge">
            <span aria-hidden="true" />
            Silent film · 60s
          </span>
          {!hasError && (
            <button
              type="button"
              className="home-film__toggle"
              onClick={togglePlayback}
              aria-label={isPlaying ? "Pause film" : "Play film"}
            >
              {isPlaying ? <Pause size={18} weight="fill" aria-hidden="true" /> : <Play size={18} weight="fill" aria-hidden="true" />}
              <span aria-hidden="true">{isPlaying ? "Pause" : "Play"}</span>
            </button>
          )}
        </div>
        <p id={summaryId}>{homeHeroVideo.summary}</p>
        <details className="home-film__details">
          <summary>What the film shows</summary>
          <ol>
            {homeHeroVideo.scenes.map((scene) => (
              <li key={scene}>{scene}</li>
            ))}
          </ol>
        </details>
      </figcaption>
    </figure>
  );
};

const HomeVideoHero = ({ eyebrow, title, body, children }) => {
  const titleId = useId();

  return (
    <section className="site-hero home-hero" aria-labelledby={titleId}>
      <div className="site-hero__glow" aria-hidden="true" />
      <div className="site-container home-hero__grid">
        <Reveal className="home-hero__copy" variant="blur-in">
          {eyebrow && <p className="site-eyebrow">{eyebrow}</p>}
          <h1 id={titleId} className="site-hero__title home-hero__title">
            {title}
          </h1>
          {body && <p className="site-hero__body">{body}</p>}
          {children}
        </Reveal>
        <div className="home-hero__media">
          <HeroFilm />
        </div>
      </div>
    </section>
  );
};

export default HomeVideoHero;
