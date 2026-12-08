import { ArrowRight, Code, StackSimple, Users } from "@phosphor-icons/react";
import { Link } from "react-router-dom";
import { profileImage } from "../../constants/constants";
import { BookCallButton, SiteLink } from "../../components/Site/Site";
import "./about.styles.scss";

const capabilities = [
  { icon: Code, title: "Full-stack engineering", description: "I design and build end-to-end software systems across frontend, backend, APIs and deployment." },
  { icon: StackSimple, title: "AI systems", description: "I build and integrate AI into real products, including agentic workflows and AI-native features that solve practical problems." },
  { icon: Users, title: "1-on-1 mentorship", description: "I work with developers 1-on-1 to sharpen their skills, build confidence and ship high-quality projects." },
];

const About = () => (
  <main className="about-redesign">
    <section className="about-redesign__hero" aria-labelledby="about-title">
      <div className="about-redesign__intro">
        <p className="about-redesign__eyebrow">About me</p>
        <h1 id="about-title">Hi, I’m Kofi.</h1>
        <p className="about-redesign__subtitle">Full-stack engineer. <span>AI builder.</span></p>
        <p className="about-redesign__lead">I build dependable software and AI systems that solve real problems.</p>
        <div className="about-redesign__actions">
          <Link className="site-button site-button--primary" to="/work">
            Explore my work <ArrowRight size={18} weight="bold" aria-hidden="true" />
          </Link>
          <SiteLink to="/book-a-call">Book a call</SiteLink>
        </div>
      </div>
      <figure className="about-redesign__portrait">
        <img src={profileImage} alt="Kofi Arhin, software engineer" width="880" height="1100" />
        <figcaption>Kofi Arhin · Software Engineer</figcaption>
      </figure>
    </section>

    <section className="about-redesign__story" aria-labelledby="about-story">
      <h2 id="about-story">Engineering first.<br />AI with purpose.</h2>
      <div>
        <p>I’m a software engineer focused on building reliable software systems and practical AI solutions. I work across the stack—from design and implementation to deployment and iteration—turning ideas into products that are useful, maintainable and ready for the real world.</p>
        <p>I also mentor developers 1-on-1, sharing the habits, tools and thinking that lead to lasting growth.</p>
      </div>
    </section>

    <section className="about-redesign__capabilities" aria-label="My capabilities">
      {capabilities.map(({ icon: Icon, title, description }) => (
        <article key={title} className="about-redesign__card">
          <div className="about-redesign__icon"><Icon size={28} aria-hidden="true" /></div>
          <h3>{title}</h3>
          <p>{description}</p>
        </article>
      ))}
    </section>

    <section className="about-redesign__contact" aria-labelledby="about-contact">
      <h2 id="about-contact">Let’s build something that works.</h2>
      <BookCallButton />
    </section>
  </main>
);

export default About;
