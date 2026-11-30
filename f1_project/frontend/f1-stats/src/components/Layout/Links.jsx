import { NavLink } from 'react-router-dom';

export const Links = ({ user, mobile = false, onNavigate }) => {
    const linkStyle = ({ isActive }) =>
        `${mobile
            ? 'flex min-h-11 items-center px-3 py-2 text-sm uppercase tracking-widest transition-colors border-b focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600'
            : 'relative inline-flex items-center px-2 py-2 text-xs uppercase tracking-widest hover:scale-102 transition-transform duration-300 transition-colors duration-300 border-b'} ${
            isActive
                ? 'font-semibold border-zinc-500 text-zinc-200'
                : 'font-medium border-transparent text-zinc-400 hover:text-white'
        }`;
    
    return (
        <ul className={mobile ? 'flex flex-col items-stretch gap-1' : 'flex flex-row gap-1 items-center lg:gap-2'}>
            <li>
                <NavLink to="/graphics" className={linkStyle} onClick={onNavigate}>
                    Gráficas
                </NavLink>
            </li>
            <li>
                <NavLink to="/drivers" className={linkStyle} onClick={onNavigate}>
                    Pilotos
                </NavLink>
            </li>
            <li>
                <NavLink to="/replays" className={linkStyle} onClick={onNavigate}>
                    Repeticiones
                </NavLink>
            </li>
            <li>
                <NavLink to="/leaderboard" className={linkStyle} onClick={onNavigate}>
                    Clasificación
                </NavLink>
            </li>
            <li>
                <NavLink to="/degradation-test" className={linkStyle} onClick={onNavigate}>
                    Degradación
                </NavLink>
            </li>
            { user && (
                <li>
                    <NavLink to="/ratings" className={linkStyle} onClick={onNavigate}>
                        Valoraciones
                    </NavLink>
                </li>
            )}
            
        </ul>
    );
};
