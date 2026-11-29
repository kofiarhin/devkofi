import { Plugs, Brain, Stack, Code, Rocket, Camera, ArrowRight } from "@phosphor-icons/react";
import { Link } from "react-router-dom";
import { profileImage } from "../../constants/constants";
import { caseStudies, homeFaq, howItWorks, positioning, services } from "../../constants/siteOffer";
import AiDemo from "../../components/Site/AiDemo";
import HomeVideoHero from "./HomeVideoHero";
import {
  Faq,
  FinalCta,
  Reveal,
  Section,
  SectionHeader,
  ShowcaseCard,
  SiteLink,
  Steps,
} from "../../components/Site/Site";

const serviceIcons = [Plugs, Brain, Stack];

const Home = () => (
  <main className="site-page">
    <HomeVideoHero title={positioning.title} />

    <section className="site-section engineer-intro" aria-labelledby="engineer-heading">
      <div className="site-container engineer-intro__grid">
        <div className="engineer-intro__portrait">
          <img src={profileImage} alt="Kofi Arhin" width="880" height="1100" loading="lazy" decoding="async" />
        </div>
        <div className="engineer-intro__copy">
          <p className="site-eyebrow">Meet the engineer</p>
          <h2 id="engineer-heading">Building <span>AI</span> that works in the real world.</h2>
          <p className="site-lead">I'm Kofi Arhin, a full-stack software engineer building AI systems, agentic workflows and practical AI-powered products.</p>
          <Link className="site-button site-button--primary" to="/about">More about me <ArrowRight size={18} aria-hidden="true" /></Link>
          <ul className="engineer-intro__skills" aria-label="Areas of expertise">
            <li><Code size={26} aria-hidden="true" />Full-stack (MERN)</li>
            <li><Stack size={26} aria-hidden="true" />AI engineering &amp; agents</li>
            <li><Rocket size={26} aria-hidden="true" />Product building</li>
            <li><Camera size={26} aria-hidden="true" />Creator &amp; photographer</li>
          </ul>
        </div>
      </div>
    </section>

    <section className="site-section ai-demo-strip" aria-labelledby="ai-demo-heading">
      <div className="site-container">
        <SectionHeader
          id="ai-demo-heading"
          eyebrow="AI at work"
          title="See what an integration does."
          body="A request comes in, the AI works through clear steps using your existing systems, and a person stays in control of the outcome."
        />
        <Reveal delay={0.1}>
          <AiDemo />
        </Reveal>
      </div>
    </section>

    <Section
      tone="raised"
      eyebrow="Services"
      title={
        <>
          Built for businesses first. Mentorship for <span className="site-gradient-text">developers.</span>
        </>
      }
      body="One engineer, three ways to work together."
    >
      <div className="site-services-editorial">
        <Reveal className="site-services-editorial__video">
          <iframe
            src="https://www.youtube-nocookie.com/embed/YRVh1yhP51g"
            title="DevKofi — AI integration and mentorship"
            allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            loading="lazy"
          />
          <noscript>
            <a href="https://youtu.be/YRVh1yhP51g" target="_blank" rel="noreferrer">
              Watch on YouTube
            </a>
          </noscript>
        </Reveal>
        <div className="site-services-editorial__grid">
          {services.map((service, index) => {
            const Icon = serviceIcons[index];
            return (
              <Reveal as="article" className={`site-services-editorial__item${index === 0 ? " site-service--featured" : ""}`} key={service.id} delay={index * 0.08}>
                <span className="site-icon" aria-hidden="true">
                  <Icon size={24} weight="duotone" />
                </span>
                <h3>{service.title}</h3>
                <p>{service.body}</p>
                <SiteLink to={service.to}>{service.cta}</SiteLink>
              </Reveal>
            );
          })}
        </div>
      </div>
    </Section>

    <Section
      eyebrow="Case studies"
      title="Real systems, built and shipped."
      body="AI agents, AI-powered products and full-stack MERN applications, built around practical problems."
    >
      <div className="site-showcase">
        <div className="site-showcase__stack">
          {caseStudies.map((study, index) => (
            <ShowcaseCard key={study.id} study={study} delay={index * 0.1} />
          ))}
        </div>
        <div className="site-actions">
          <SiteLink to="/work">View all work</SiteLink>
        </div>
      </div>
    </Section>

    <Section eyebrow="How it works" title="Three steps from first call to real progress.">
      <Steps steps={howItWorks} />
    </Section>

    <Section eyebrow="FAQ" title="Questions people ask first.">
      <Faq items={homeFaq} />
    </Section>

    <FinalCta />
  </main>
);

export default Home;
