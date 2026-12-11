import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Contact from '../../src/Pages/Contact/Contact';
import Footer from '../../src/Pages/Footer/Footer';

vi.mock('../../src/hooks/useContactMutation', () => ({
  default: () => ({ mutate: vi.fn(), reset: vi.fn() }),
}));

describe('Public business contact email', () => {
  it('uses the business address for both direct contact links', () => {
    render(<MemoryRouter><Contact /></MemoryRouter>);

    expect(screen.getByRole('link', { name: 'Email directly' }))
      .toHaveAttribute('href', 'mailto:info@devkofi.com?subject=DevKofi%20enquiry');
    expect(screen.getByRole('link', { name: 'info@devkofi.com' }))
      .toHaveAttribute('href', 'mailto:info@devkofi.com');
  });

  it('shows the same address in the shared footer', () => {
    render(<MemoryRouter><Footer /></MemoryRouter>);

    expect(within(screen.getByRole('contentinfo')).getByRole('link', { name: 'info@devkofi.com' }))
      .toHaveAttribute('href', 'mailto:info@devkofi.com');
  });
});
