import { useState, useEffect, useId, useRef } from 'react';
import { Menu, X } from 'lucide-react';
import { Link } from 'react-router-dom'; 
import { Links } from './Links';
import { DropdownMenuAvatar } from '@/components/custom/DropdownMenuAvatar';
import { useAuth } from '@/hooks/useAuth';
import { fetchProfileById } from '@/service/supabaseService';

export const Header = ({ variant = "solid" }) => {
    const [isScrolled, setIsScrolled] = useState(false);
    const [profile, setProfile] = useState(null);
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [isMenuVisible, setIsMenuVisible] = useState(false);
    const headerRef = useRef(null);
    const menuButtonRef = useRef(null);
    const mobileMenuId = useId();
    const { user, loading, isLoggedIn } = useAuth();

    useEffect(() => {
        if (!isMenuOpen) return;

        const handleKeyDown = (event) => {
            if (event.key === 'Escape') {
                setIsMenuOpen(false);
                menuButtonRef.current?.focus();
            }
        };
        const handlePointerDown = (event) => {
            if (!headerRef.current?.contains(event.target)) {
                setIsMenuOpen(false);
            }
        };
        const handleResize = () => {
            if (window.innerWidth >= 1280) {
                setIsMenuOpen(false);
                setIsMenuVisible(false);
            }
        };

        document.addEventListener('keydown', handleKeyDown);
        document.addEventListener('pointerdown', handlePointerDown);
        window.addEventListener('resize', handleResize);
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            document.removeEventListener('pointerdown', handlePointerDown);
            window.removeEventListener('resize', handleResize);
        };
    }, [isMenuOpen]);

    useEffect(() => {
        if (isMenuOpen || !isMenuVisible) return;

        const timeout = window.setTimeout(() => setIsMenuVisible(false), 700);
        return () => window.clearTimeout(timeout);
    }, [isMenuOpen, isMenuVisible]);

    useEffect(() => {
        if (variant !== "dynamic") return;
        const handleScroll = () => setIsScrolled(window.scrollY > 50);
        window.addEventListener('scroll', handleScroll);
        return () => window.removeEventListener('scroll', handleScroll);
    }, [variant]);

    useEffect(() => {
        if (!user?.id) return;
        fetchProfileById(user.id).then(setProfile);
    }, [user?.id]);

    // Cuando el usuario cambia su foto de perfil, el servicio guarda una URL versionada
    // en BD y ProfileHeader emite este evento: actualizamos el avatar al instante sin
    // volver a consultar Supabase.
    useEffect(() => {
        const handleAvatarUpdated = (event) => {
            const { userId, avatarUrl } = event.detail || {};
            if (!userId || userId !== user?.id) return;
            setProfile((prev) => (prev ? { ...prev, avatar_url: avatarUrl } : prev));
        };
        window.addEventListener('avatar-updated', handleAvatarUpdated);
        return () => window.removeEventListener('avatar-updated', handleAvatarUpdated);
    }, [user?.id]);

    const headerStyles = variant === "dynamic"
        ? `fixed top-0 left-0 w-screen min-w-full ${isScrolled 
            ? 'bg-zinc-950/80 backdrop-blur-md border-slate-700 py-3 xl:py-4 shadow-2xl'
            : 'bg-transparent border-transparent py-3 xl:py-7'}`
        : 'relative bg-zinc-950 border-slate-700 py-3 xl:py-6';

    return (
        <header
            ref={headerRef}
            className={`flex z-50 justify-between items-center px-4 xl:px-8 transition-all duration-500 border-b ${headerStyles} ${isMenuOpen ? 'max-xl:bg-zinc-950/95 max-xl:backdrop-blur-md' : ''}`}
        >
            <div className='flex flex-row items-center align-baseline z-10'>
                <div className='h-7 rounded-md w-1 bg-red-600 mx-2' />
                <h1 className="text-red-600 font-black italic text-xl sm:text-3xl select-none whitespace-nowrap">
                    <Link to="/" onClick={() => setIsMenuOpen(false)}>
                        <span className='text-white'>F1</span> INSIGHTS
                    </Link>
                </h1>
            </div>

            <nav aria-label="Navegación principal" className="absolute left-1/2 transform -translate-x-1/2 hidden xl:block">
                <Links user={user}/>
            </nav>
            
            <div className='z-10 hidden xl:flex items-center justify-end gap-4 shrink-0 min-w-37.5'>
                {loading ? (
                    <div className="w-8 h-8 rounded-full bg-zinc-800 animate-pulse" />
                ) : isLoggedIn ? (
                    <div className='flex items-center gap-2'>
                        <div className='text-zinc-400 font-medium'>
                            {user?.user_metadata?.username || profile?.username}
                        </div>
                        <DropdownMenuAvatar avatar={profile?.avatar_url} profileId={profile?.id} />
                    </div>
                ) : (
                    <>
                        <Link
                            to='/register'
                            className='text-zinc-300 text-xs font-semibold uppercase tracking-widest hover:text-white transition-colors duration-300 px-3 py-2 border border-zinc-700 rounded-md hover:border-zinc-500 hover:bg-zinc-800/50'
                        >
                            Registrarse
                        </Link>
                        <Link
                            to='/login'
                            className='text-zinc-300 text-xs font-semibold uppercase tracking-widest hover:text-white transition-colors duration-300 px-3 py-2 border border-zinc-700 rounded-md hover:border-zinc-500 hover:bg-zinc-800/50'
                        >
                            Acceder
                        </Link>
                    </>
                )}
            </div>

            <div className='z-10 flex items-center gap-1 xl:hidden'>
                {loading ? (
                    <div className="w-8 h-8 rounded-full bg-zinc-800 animate-pulse" />
                ) : isLoggedIn ? (
                    <DropdownMenuAvatar avatar={profile?.avatar_url} profileId={profile?.id} />
                ) : null}
                <button
                    ref={menuButtonRef}
                    type="button"
                    aria-label={isMenuOpen ? 'Cerrar menú' : 'Abrir menú'}
                    aria-expanded={isMenuOpen}
                    aria-controls={mobileMenuId}
                    onClick={() => {
                        if (!isMenuOpen) setIsMenuVisible(true);
                        setIsMenuOpen((open) => !open);
                    }}
                    className='flex size-11 items-center justify-center rounded-md text-zinc-200 hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600'
                >
                    {isMenuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
                </button>
            </div>

            <div
                id={mobileMenuId}
                hidden={!isMenuVisible}
                inert={!isMenuOpen}
                aria-hidden={!isMenuOpen}
                onAnimationEnd={(event) => {
                    if (event.target === event.currentTarget && event.animationName === 'fade-out-up' && !isMenuOpen) {
                        setIsMenuVisible(false);
                    }
                }}
                className={`absolute top-full right-0 left-0 max-h-[calc(100dvh-5rem)] overflow-y-auto border-b border-slate-700 bg-zinc-950 px-4 py-4 shadow-2xl xl:hidden animate-duration-250 ${isMenuOpen ? 'animate-fade-in-down' : 'pointer-events-none opacity-0 animate-fade-out-up'}`}
            >
                <nav aria-label="Navegación móvil">
                    <Links user={user} mobile onNavigate={() => setIsMenuOpen(false)} />
                </nav>
                {!loading && !isLoggedIn && (
                    <div className='mt-4 flex flex-wrap gap-3 border-t border-zinc-800 pt-4'>
                        <Link
                            to='/register'
                            onClick={() => setIsMenuOpen(false)}
                            className='inline-flex min-h-11 items-center justify-center rounded-md border border-zinc-700 px-4 text-xs font-semibold uppercase tracking-widest text-zinc-300 transition-colors hover:border-zinc-500 hover:bg-zinc-800/50 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600'
                        >
                            Registrarse
                        </Link>
                        <Link
                            to='/login'
                            onClick={() => setIsMenuOpen(false)}
                            className='inline-flex min-h-11 items-center justify-center rounded-md border border-zinc-700 px-4 text-xs font-semibold uppercase tracking-widest text-zinc-300 transition-colors hover:border-zinc-500 hover:bg-zinc-800/50 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600'
                        >
                            Acceder
                        </Link>
                    </div>
                )}
            </div>
        </header>
    );
};