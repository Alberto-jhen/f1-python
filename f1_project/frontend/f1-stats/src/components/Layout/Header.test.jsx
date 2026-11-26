import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuth } from '@/hooks/useAuth';
import { fetchProfileById } from '@/service/supabaseService';
import { Header } from './Header';

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/service/supabaseService', () => ({ fetchProfileById: vi.fn() }));
vi.mock('@/components/custom/DropdownMenuAvatar', () => ({
    DropdownMenuAvatar: () => <button type="button">Cuenta</button>,
}));

const Location = () => {
    const location = useLocation();
    return <span data-testid="location">{location.pathname}</span>;
};

const renderHeader = (props = {}) => render(
    <MemoryRouter initialEntries={['/drivers']}>
        <Header {...props} />
        <Location />
    </MemoryRouter>
);

const finishAnimation = (element, animationName) => {
    const event = new Event('webkitAnimationEnd', { bubbles: true });
    Object.defineProperty(event, 'animationName', { value: animationName });
    fireEvent(element, event);
};

describe('Header responsive navigation', () => {
    beforeEach(() => {
        useAuth.mockReturnValue({ user: null, loading: false, isLoggedIn: false });
        fetchProfileById.mockResolvedValue(null);
    });

    it('opens the mobile menu with navigation and sign-in links, then closes when navigating', () => {
        renderHeader();
        const button = screen.getByRole('button', { name: 'Abrir menú' });
        const panel = document.getElementById(button.getAttribute('aria-controls'));

        expect(button).toHaveAttribute('aria-expanded', 'false');
        expect(panel).not.toBeVisible();

        fireEvent.click(button);

        expect(button).toHaveAttribute('aria-expanded', 'true');
        expect(button).toHaveAccessibleName('Cerrar menú');
        expect(panel).toBeVisible();
        expect(panel).toHaveClass('animate-fade-in-down');
        expect(panel).not.toHaveAttribute('inert');
        expect(within(panel).getByRole('link', { name: 'Pilotos' })).toHaveAttribute('aria-current', 'page');
        expect(within(panel).getByRole('link', { name: 'Registrarse' })).toHaveAttribute('href', '/register');
        expect(within(panel).getByRole('link', { name: 'Acceder' })).toHaveAttribute('href', '/login');
        expect(within(panel).queryByRole('link', { name: 'Valoraciones' })).not.toBeInTheDocument();

        fireEvent.click(within(panel).getByRole('link', { name: 'Gráficas' }));

        expect(screen.getByTestId('location')).toHaveTextContent('/graphics');
        expect(button).toHaveAttribute('aria-expanded', 'false');
        expect(panel).toHaveClass('animate-fade-out-up');
        expect(panel).toHaveAttribute('aria-hidden', 'true');
        expect(panel).toHaveAttribute('inert');

        finishAnimation(panel, 'fade-out-up');
        expect(panel).not.toBeVisible();
    });

    it('keeps the menu open when reopened before the exit animation finishes', () => {
        vi.useFakeTimers();
        try {
            renderHeader();
            const button = screen.getByRole('button', { name: 'Abrir menú' });
            const panel = document.getElementById(button.getAttribute('aria-controls'));

            fireEvent.click(button);
            fireEvent.click(button);
            fireEvent.click(button);
            finishAnimation(panel, 'fade-out-up');
            act(() => vi.advanceTimersByTime(700));

            expect(button).toHaveAttribute('aria-expanded', 'true');
            expect(panel).toBeVisible();
            expect(panel).not.toHaveAttribute('inert');
            expect(panel).toHaveClass('animate-fade-in-down');
        } finally {
            vi.useRealTimers();
        }
    });

    it('hides the menu if the exit animation does not fire an end event', () => {
        vi.useFakeTimers();
        try {
            renderHeader();
            const button = screen.getByRole('button', { name: 'Abrir menú' });
            const panel = document.getElementById(button.getAttribute('aria-controls'));

            fireEvent.click(button);
            fireEvent.click(button);
            act(() => vi.advanceTimersByTime(700));

            expect(panel).not.toBeVisible();
        } finally {
            vi.useRealTimers();
        }
    });

    it('shows ratings and the account control for signed-in users', async () => {
        useAuth.mockReturnValue({
            user: { id: 'user-1', user_metadata: { username: 'Alberto' } },
            loading: false,
            isLoggedIn: true,
        });
        fetchProfileById.mockResolvedValue({ id: 'user-1' });
        renderHeader();

        fireEvent.click(screen.getByRole('button', { name: 'Abrir menú' }));
        const panel = screen.getByRole('navigation', { name: 'Navegación móvil' }).parentElement;

        expect(within(panel).getByRole('link', { name: 'Valoraciones' })).toHaveAttribute('href', '/ratings');
        expect(within(panel).queryByRole('link', { name: 'Acceder' })).not.toBeInTheDocument();
        expect(screen.getAllByRole('button', { name: 'Cuenta' })).toHaveLength(2);
        await waitFor(() => expect(fetchProfileById).toHaveBeenCalledWith('user-1'));
    });

    it('closes with Escape and returns focus to the menu button', () => {
        renderHeader();
        const button = screen.getByRole('button', { name: 'Abrir menú' });
        fireEvent.click(button);
        within(screen.getByRole('navigation', { name: 'Navegación móvil' }))
            .getByRole('link', { name: 'Pilotos' }).focus();

        fireEvent.keyDown(document, { key: 'Escape' });

        expect(button).toHaveAttribute('aria-expanded', 'false');
        expect(button).toHaveFocus();
    });

    it('closes when clicking outside or switching to a desktop-sized viewport', () => {
        renderHeader();
        const button = screen.getByRole('button', { name: 'Abrir menú' });
        fireEvent.click(button);
        fireEvent.pointerDown(document.body);
        expect(button).toHaveAttribute('aria-expanded', 'false');

        fireEvent.click(button);
        const originalWidth = window.innerWidth;
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
        fireEvent.resize(window);
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
        expect(button).toHaveAttribute('aria-expanded', 'false');
    });

    it('keeps the desktop navigation and original desktop spacing', () => {
        renderHeader({ variant: 'dynamic' });

        expect(screen.getByRole('navigation', { name: 'Navegación principal' })).toHaveClass('hidden', 'xl:block');
        expect(screen.getByRole('banner')).toHaveClass('xl:px-8', 'xl:py-7');
        expect(screen.getByRole('button', { name: 'Abrir menú' }).parentElement).toHaveClass('xl:hidden');
    });
});
