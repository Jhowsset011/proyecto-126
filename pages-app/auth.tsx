// Login de KODEX Radar (solo en la versión servida desde Cloudflare).
import {useEffect, useState} from 'react';
import kodexLogo from './assets/kodex-logo.png';
import {AlertCircle, Eye, EyeOff, KeyRound, Loader2, LogIn, Radar, ShieldCheck, UserPlus} from 'lucide-react';

export const serverMode = import.meta.env.VITE_APP_MODE === 'server';
export type User = {id: number; username: string; name: string; role: 'admin' | 'member'; active: boolean; mustChange: boolean; createdAt: string; lastLogin: string | null};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// Llamadas al servidor de la misma página (cookie de sesión HttpOnly, enviada automáticamente).
export async function apiFetch<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, body === undefined ? {credentials: 'same-origin'} : {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal: AbortSignal.timeout(60000)});
  } catch {
    throw new ApiError(0, 'No se pudo conectar con el servidor. Revisa tu conexión.');
  }
  const data = (await res.json().catch(() => ({}))) as {error?: string};
  if (res.status === 401 && path !== '/api/login' && path !== '/api/password') window.dispatchEvent(new Event('kr:logout'));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'Error del servidor (' + res.status + ').');
  return data as T;
}

function PasswordInput({label, value, onChange, autoComplete, hint}: {label: string; value: string; onChange: (v: string) => void; autoComplete: string; hint?: string}) {
  const [show, setShow] = useState(false);
  return <label className="auth-field"><span>{label}</span><div className="auth-password"><input type={show ? 'text' : 'password'} value={value} onChange={e => onChange(e.target.value)} autoComplete={autoComplete} required maxLength={128} /><button type="button" aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'} onClick={() => setShow(!show)}>{show ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>{hint && <small>{hint}</small>}</label>;
}

const PASSWORD_HINT = 'Mínimo 10 caracteres, con letras y números.';

function Shell({title, subtitle, children}: {title: string; subtitle: string; children: React.ReactNode}) {
  return <div className="auth-page">
    <section className="auth-hero" aria-hidden="true">
      <div className="auth-brand"><img src={kodexLogo} alt="" /><span>RADAR DE DEMANDA</span></div>
      <div className="auth-hero-copy"><h2>Decide qué vender con <em>datos reales de RD.</em></h2><p>Búsquedas mensuales en Google, tendencias de 12 meses y comparación de productos para tu tienda.</p></div>
      <ul><li><ShieldCheck size={17} />Acceso privado para tu equipo</li><li><Radar size={17} />Demanda real de República Dominicana</li></ul>
    </section>
    <section className="auth-panel"><div className="auth-card"><div className="auth-mobile-brand"><img src={kodexLogo} alt="KODEX Gaming" /><span>RADAR DE DEMANDA</span></div><h1>{title}</h1><p className="auth-subtitle">{subtitle}</p>{children}</div></section>
  </div>;
}

function ErrorBox({error}: {error: string}) {
  return error ? <div className="notice error" role="alert"><AlertCircle size={17} /><span>{error}</span></div> : null;
}

function LoginForm({onDone}: {onDone: (u: User) => void}) {
  const [username, setUsername] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  return <Shell title="Inicia sesión" subtitle="Accede con el usuario y la contraseña que te dio el administrador.">
    <form className="auth-form" onSubmit={async e => {e.preventDefault(); setBusy(true); setError(''); try {onDone((await apiFetch<{user: User}>('/api/login', {username, password})).user);} catch (err) {setError((err as Error).message); setPassword('');} finally {setBusy(false);}}}>
      <label className="auth-field"><span>Usuario</span><input value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={32} autoFocus /></label>
      <PasswordInput label="Contraseña" value={password} onChange={setPassword} autoComplete="current-password" />
      <ErrorBox error={error} />
      <button className="btn primary full" disabled={busy}>{busy ? <Loader2 size={17} className="spin" /> : <LogIn size={17} />}Entrar</button>
      <p className="auth-foot">¿Olvidaste tu contraseña? Pide al administrador que te asigne una nueva.</p>
    </form>
  </Shell>;
}

function SetupForm({onDone}: {onDone: (u: User) => void}) {
  const [setupCode, setSetupCode] = useState(''), [name, setName] = useState(''), [username, setUsername] = useState(''), [password, setPassword] = useState(''), [repeat, setRepeat] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  return <Shell title="Crea el administrador" subtitle="Primera vez: crea tu cuenta de administrador con el código de instalación (SETUP_CODE) que guardaste en Cloudflare.">
    <form className="auth-form" onSubmit={async e => {e.preventDefault(); if (password !== repeat) {setError('Las contraseñas no coinciden.'); return;} setBusy(true); setError(''); try {onDone((await apiFetch<{user: User}>('/api/setup', {setupCode, name, username, password})).user);} catch (err) {setError((err as Error).message);} finally {setBusy(false);}}}>
      <PasswordInput label="Código de instalación" value={setupCode} onChange={setSetupCode} autoComplete="off" />
      <label className="auth-field"><span>Tu nombre</span><input value={name} onChange={e => setName(e.target.value)} autoComplete="name" required maxLength={60} /></label>
      <label className="auth-field"><span>Usuario</span><input value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={32} /><small>3 a 32 caracteres: letras, números, punto o guion.</small></label>
      <PasswordInput label="Contraseña" value={password} onChange={setPassword} autoComplete="new-password" hint={PASSWORD_HINT} />
      <PasswordInput label="Repetir contraseña" value={repeat} onChange={setRepeat} autoComplete="new-password" />
      <ErrorBox error={error} />
      <button className="btn primary full" disabled={busy}>{busy ? <Loader2 size={17} className="spin" /> : <UserPlus size={17} />}Crear administrador</button>
    </form>
  </Shell>;
}

export function ChangePasswordForm({forced, onDone, onCancel}: {forced?: boolean; onDone: () => void; onCancel?: () => void}) {
  const [current, setCurrent] = useState(''), [next, setNext] = useState(''), [repeat, setRepeat] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const form = <form className="auth-form" onSubmit={async e => {e.preventDefault(); if (next !== repeat) {setError('Las contraseñas nuevas no coinciden.'); return;} setBusy(true); setError(''); try {await apiFetch('/api/password', {current, next}); onDone();} catch (err) {setError((err as Error).message);} finally {setBusy(false);}}}>
    <PasswordInput label={forced ? 'Contraseña temporal' : 'Contraseña actual'} value={current} onChange={setCurrent} autoComplete="current-password" />
    <PasswordInput label="Nueva contraseña" value={next} onChange={setNext} autoComplete="new-password" hint={PASSWORD_HINT} />
    <PasswordInput label="Repetir nueva contraseña" value={repeat} onChange={setRepeat} autoComplete="new-password" />
    <ErrorBox error={error} />
    <div className="auth-actions">{onCancel && <button type="button" className="btn" onClick={onCancel}>Cancelar</button>}<button className="btn primary" disabled={busy}>{busy ? <Loader2 size={17} className="spin" /> : <KeyRound size={17} />}Guardar contraseña</button></div>
  </form>;
  return forced ? <Shell title="Cambia tu contraseña" subtitle="Tu contraseña es temporal. Elige una nueva para continuar.">{form}</Shell> : form;
}

// Protege toda la aplicación: muestra el login, la creación del administrador o el cambio obligatorio de contraseña.
export function AuthGate({children}: {children: (user: User, logout: () => Promise<void>) => React.ReactNode}) {
  const [state, setState] = useState<{loading: boolean; needsSetup: boolean; user: User | null; error: string}>({loading: true, needsSetup: false, user: null, error: ''});
  const load = async () => {
    try {
      const s = await apiFetch<{needsSetup: boolean; user: User | null}>('/api/session');
      setState({loading: false, needsSetup: s.needsSetup, user: s.user, error: ''});
    } catch (e) {
      setState(prev => ({...prev, loading: false, error: (e as Error).message}));
    }
  };
  useEffect(() => {
    let live = true;
    apiFetch<{needsSetup: boolean; user: User | null}>('/api/session').then(s => {if (live) setState({loading: false, needsSetup: s.needsSetup, user: s.user, error: ''});}, e => {if (live) setState(prev => ({...prev, loading: false, error: (e as Error).message}));});
    const out = () => setState(prev => ({...prev, user: null}));
    window.addEventListener('kr:logout', out);
    return () => {live = false; window.removeEventListener('kr:logout', out);};
  }, []);
  const logout = async () => {
    await apiFetch('/api/logout', {}).catch(() => undefined);
    setState(prev => ({...prev, user: null}));
  };
  if (state.loading) return <div className="auth-loading"><Loader2 size={24} className="spin" />Cargando KODEX Radar…</div>;
  if (state.error && !state.user) return <Shell title="Sin conexión" subtitle={state.error}><button className="btn primary full" onClick={() => {setState(s => ({...s, loading: true})); void load();}}>Reintentar</button></Shell>;
  if (state.needsSetup) return <SetupForm onDone={user => setState({loading: false, needsSetup: false, user, error: ''})} />;
  if (!state.user) return <LoginForm onDone={user => setState(s => ({...s, user}))} />;
  if (state.user.mustChange) return <ChangePasswordForm forced onDone={() => void load()} />;
  return <>{children(state.user, logout)}</>;
}
