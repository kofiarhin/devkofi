import * as React from 'react';
import '@testing-library/jest-dom';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Framer Motion's whileInView requires IntersectionObserver, which jsdom doesn't provide
globalThis.IntersectionObserver = class IntersectionObserver {
  constructor() {}
  observe() {}
  unobserve() {}
  disconnect() {}
};

// jsdom doesn't implement media playback; stub it so components that autoplay video render quietly.
Object.defineProperty(HTMLMediaElement.prototype, 'play', {
  configurable: true,
  writable: true,
  value: function play() { return Promise.resolve(); },
});
Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
  configurable: true,
  writable: true,
  value: function pause() {},
});
