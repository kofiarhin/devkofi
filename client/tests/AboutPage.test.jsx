import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import About from '../src/Pages/About/About';

describe('About page editorial redesign', () => {
  it('introduces Kofi with one portrait, three capabilities and working navigation', () => {
    render(<MemoryRouter><About /></MemoryRouter>);
    const page = screen.getByRole('main');
    expect(within(page).getByRole('heading', { level: 1, name: 'Hi, I’m Kofi.' })).toBeInTheDocument();
    expect(within(page).getAllByRole('img')).toHaveLength(1);
    expect(within(page).getAllByRole('article')).toHaveLength(3);
    expect(within(page).getByRole('link', { name: 'Explore my work' })).toHaveAttribute('href', '/work');
    expect(within(page).getByRole('link', { name: 'Book a call' })).toHaveAttribute('href', '/book-a-call');
    expect(within(page).getByRole('link', { name: 'Book a free intro call' })).toHaveAttribute('href', '/book-a-call');
  });
});
