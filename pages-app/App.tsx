// Estructura de KODEX Radar: menú lateral, barra superior y las tres secciones.
import {useState} from 'react';
import {BookOpen, CalendarClock, CalendarRange, ChevronRight, Globe, LogOut, Menu, Radar, ShieldCheck, TrendingUp, Users} from 'lucide-react';
import {DemandView} from './Demand';
import {MethodView} from './Method';
import {DailyPage} from './DemandDaily';
import {ForecastPage} from './Forecast';
import {UsersView, AccountPanel} from './Users';
import type {User} from './auth';
import kodexLogo from './assets/kodex-logo.png';

export const VERSION = '3.0.0';
type Nav = 'demanda' | 'dias' | 'pronostico' | 'metodo' | 'usuarios' | 'cuenta';

const PAGES: Record<Nav, {title: React.ReactNode; text: string}> = {
  demanda: {title: <>Mide la demanda real de <em>tu producto.</em></>, text: 'Búsquedas mensuales en Google desde República Dominicana: un producto, una comparación o una lista de hasta 1,000 palabras.'},
  dias: {title: <>La demanda <em>día a día.</em></>, text: 'Elige hasta 5 productos y un mes: búsquedas estimadas de cada día, calendario, quincena, día de la semana y comparación con el mes anterior.'},
  pronostico: {title: <>Adelántate a los <em>días fuertes.</em></>, text: 'Pronóstico de qué días se buscará más cada producto, aprendido de cómo se movió el mercado: día de la semana, quincena y fechas comerciales de RD.'},
  metodo: {title: 'Datos claros. Decisiones propias.', text: 'De dónde sale cada número, cómo leerlo, cuánto cuesta y cuáles son sus límites.'},
  usuarios: {title: 'Tu equipo, con acceso seguro.', text: 'Crea usuarios para tus empleados, asigna roles y desactiva accesos cuando haga falta.'},
  cuenta: {title: 'Tu cuenta.', text: 'Cambia tu contraseña. Se cerrarán tus sesiones en otros dispositivos.'},
};

export default function App({user, onLogout}: {user?: User; onLogout?: () => Promise<void>} = {}) {
  const [nav, setNav] = useState<Nav>('demanda'), [mobile, setMobile] = useState(false), [preset, setPreset] = useState<{keywords: string[]; n: number} | undefined>();
  const navs: {id: Nav; label: string; icon: typeof Radar}[] = [
    {id: 'demanda', label: 'Demanda en Google', icon: TrendingUp},
    {id: 'dias', label: 'Demanda por días', icon: CalendarRange},
    {id: 'pronostico', label: 'Calendario de pronóstico', icon: CalendarClock},
    {id: 'metodo', label: 'Fuentes y método', icon: BookOpen},
    ...(user?.role === 'admin' ? [{id: 'usuarios' as const, label: 'Usuarios', icon: Users}] : user ? [{id: 'cuenta' as const, label: 'Mi cuenta', icon: Users}] : []),
  ];
  const go = (id: Nav) => {
    setNav(id);
    setMobile(false);
    window.scrollTo({top: 0});
  };
  const page = PAGES[nav];

  return <div className="app-shell">
    <aside className={'sidebar ' + (mobile ? 'open' : '')}>
      <a className="brand" href="./" aria-label="KODEX Radar inicio"><img className="brand-logo" src={kodexLogo} alt="KODEX Gaming" /><span className="brand-sub">RADAR DE DEMANDA</span></a>
      <p className="nav-label">TU ESPACIO DE ANÁLISIS</p>
      <nav>{navs.map(n => <button key={n.id} className={nav === n.id ? 'active' : ''} onClick={() => go(n.id)}><n.icon size={19} />{n.label}</button>)}</nav>
      <div className="sidebar-bottom">
        <div className="scope-box"><Globe size={19} /><strong>Enfoque dominicano</strong><p>Búsquedas reales de Google en RD.<br />Decisiones con evidencia.</p></div>
        <button className="method-link" onClick={() => go('metodo')}><ShieldCheck size={16} />Cómo medimos los datos</button>
        <div className="sidebar-version">KODEX RADAR <span>v{VERSION}</span></div>
      </div>
    </aside>
    {mobile && <button className="sidebar-scrim" aria-label="Cerrar navegación" onClick={() => setMobile(false)} />}
    <div className="main-shell">
      <header className="topbar">
        <button className="mobile-toggle" aria-label="Abrir navegación" onClick={() => setMobile(!mobile)}><Menu size={21} /></button>
        <div className="breadcrumb">Tu espacio <ChevronRight size={14} /><strong>{navs.find(n => n.id === nav)?.label}</strong></div>
        <div className="topbar-right">
          <span className="country"><span>🇩🇴</span> República Dominicana</span><span className="divider" />
          {user ? <><span className="user-name">{user.name}</span><span className="user-avatar" title={user.username}>{user.name.slice(0, 1).toUpperCase()}</span><button className="btn subtle logout" onClick={() => void onLogout?.()}><LogOut size={15} />Salir</button></> : <span className="user-avatar">K</span>}
        </div>
      </header>
      <main>
        {!user && <div className="local-storage-note"><Radar size={15} /><span>Versión pública de ejemplo · Datos reales de una prueba en DataForSEO</span></div>}
        <div className="page-heading"><div><div className="eyebrow"><span className="little-line" /> INTELIGENCIA PARA VENDER MEJOR</div><h1>{page.title}</h1><p>{page.text}</p></div></div>
        {nav === 'demanda' && <DemandView onDays={k => {setPreset({keywords: k, n: Date.now()}); go('dias');}} onForecast={k => {setPreset({keywords: k, n: Date.now()}); go('pronostico');}} />}
        {nav === 'dias' && <DailyPage key={'d' + (preset?.n ?? 0)} preset={preset} onDemand={() => go('demanda')} />}
        {nav === 'pronostico' && <ForecastPage key={'p' + (preset?.n ?? 0)} preset={preset} />}
        {nav === 'metodo' && <MethodView />}
        {nav === 'usuarios' && user && <UsersView me={user} />}
        {nav === 'cuenta' && user && <div className="users-view"><AccountPanel /></div>}
        <footer><span><Radar size={15} /> KODEX RADAR</span><p>República Dominicana · Evidencia antes de invertir.</p><button onClick={() => go('metodo')}>Datos y metodología <ChevronRight size={12} /></button></footer>
      </main>
    </div>
  </div>;
}
