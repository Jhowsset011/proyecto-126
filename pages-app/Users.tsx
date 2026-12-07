// Gestión de usuarios (solo administradores) y cambio de la propia contraseña.
import {useEffect, useState} from 'react';
import {AlertCircle, Check, Copy, KeyRound, Loader2, ShieldCheck, UserPlus, Users as UsersIcon} from 'lucide-react';
import {ChangePasswordForm, apiFetch, type User} from './auth';

const when = (d: string | null) => (d ? new Date(d).toLocaleString('es-DO', {timeZone: 'America/Santo_Domingo', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit'}) : 'Nunca');

// Contraseña temporal legible: 4 grupos de letras y números (evita caracteres confusos).
function tempPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const s = [...bytes].map(b => chars[b % chars.length]).join('');
  const p = s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8, 12);
  return /\d/.test(p) ? p : p.slice(0, -1) + '7';
}

function TempPasswordNotice({user, password, onClose}: {user: string; password: string; onClose: () => void}) {
  const [copied, setCopied] = useState(false);
  return <div className="temp-password" role="status">
    <KeyRound size={20} />
    <div><strong>Contraseña temporal de «{user}»</strong><p>Entrégasela en persona o por un canal privado. Se muestra solo ahora; al entrar, el sistema le pedirá cambiarla.</p><code>{password}</code></div>
    <div className="temp-actions"><button className="btn" onClick={async () => {await navigator.clipboard?.writeText(password); setCopied(true);}}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copiada' : 'Copiar'}</button><button className="btn subtle" onClick={onClose}>Listo</button></div>
  </div>;
}

export function UsersView({me}: {me: User}) {
  const [users, setUsers] = useState<User[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState(''), [busy, setBusy] = useState('');
  const [name, setName] = useState(''), [username, setUsername] = useState(''), [role, setRole] = useState<'member' | 'admin'>('member');
  const [issued, setIssued] = useState<{user: string; password: string} | null>(null);

  const load = async () => {
    try {
      setUsers((await apiFetch<{users: User[]}>('/api/users')).users);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    let live = true;
    apiFetch<{users: User[]}>('/api/users').then(r => {if (live) {setUsers(r.users); setLoading(false);}}, e => {if (live) {setError((e as Error).message); setLoading(false);}});
    return () => {live = false;};
  }, []);

  const update = async (u: User, body: Record<string, unknown>, label: string) => {
    setBusy(label + u.id);
    setError('');
    try {
      await apiFetch('/api/users/' + u.id, body);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  return <div className="users-view">
    <section className="panel">
      <div className="panel-header"><div><span className="section-eyebrow">ACCESO DEL EQUIPO</span><h2>Usuarios <span className="count-tag">{users.length}</span></h2></div><UsersIcon size={22} className="mint-text" /></div>
      {issued && <TempPasswordNotice user={issued.user} password={issued.password} onClose={() => setIssued(null)} />}
      {error && <div className="notice error users-error" role="alert"><AlertCircle size={17} /><span>{error}</span></div>}
      {loading ? <div className="loading"><Loader2 size={22} className="spin" />Cargando usuarios…</div> : <div className="table-wrap"><table><thead><tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Estado</th><th>Último acceso</th><th /></tr></thead><tbody>
        {users.map(u => <tr key={u.id}>
          <td><strong>{u.name}</strong>{u.id === me.id && <small>Tú</small>}</td>
          <td><code>{u.username}</code></td>
          <td><span className={'badge ' + (u.role === 'admin' ? 'violet' : 'muted')}>{u.role === 'admin' ? 'Administrador' : 'Miembro'}</span></td>
          <td><span className={'badge ' + (!u.active ? 'red' : u.mustChange ? 'amber' : 'mint')}>{!u.active ? 'Desactivado' : u.mustChange ? 'Debe cambiar contraseña' : 'Activo'}</span></td>
          <td>{when(u.lastLogin)}</td>
          <td className="row-actions">{u.id !== me.id && <>
            <button className="btn subtle" disabled={!!busy} onClick={() => {const password = tempPassword(); void update(u, {password}, 'pw').then(() => setIssued({user: u.username, password}));}}>{busy === 'pw' + u.id ? <Loader2 size={14} className="spin" /> : <KeyRound size={14} />}Nueva contraseña</button>
            <button className="btn subtle" disabled={!!busy} onClick={() => void update(u, {role: u.role === 'admin' ? 'member' : 'admin'}, 'role')}>{u.role === 'admin' ? 'Quitar admin' : 'Hacer admin'}</button>
            <button className={'btn subtle ' + (u.active ? 'danger' : '')} disabled={!!busy} onClick={() => {if (!u.active || confirm(`¿Desactivar a ${u.name}? No podrá entrar hasta que lo reactives.`)) void update(u, {active: !u.active}, 'act');}}>{u.active ? 'Desactivar' : 'Reactivar'}</button>
          </>}</td>
        </tr>)}
      </tbody></table></div>}
    </section>

    <div className="users-grid">
      <section className="panel">
        <div className="panel-header"><div><span className="section-eyebrow">NUEVO ACCESO</span><h2>Añadir usuario</h2></div><UserPlus size={21} className="mint-text" /></div>
        <form className="users-form" onSubmit={async e => {
          e.preventDefault();
          const password = tempPassword();
          setBusy('create');
          setError('');
          try {
            await apiFetch('/api/users', {name, username, role, password});
            setIssued({user: username.trim().toLowerCase(), password});
            setName(''); setUsername(''); setRole('member');
            await load();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy('');
          }
        }}>
          <label className="auth-field"><span>Nombre</span><input value={name} onChange={e => setName(e.target.value)} required maxLength={60} placeholder="María Pérez" /></label>
          <label className="auth-field"><span>Usuario</span><input value={username} onChange={e => setUsername(e.target.value)} required maxLength={32} autoCapitalize="none" spellCheck={false} placeholder="maria" /></label>
          <label className="auth-field"><span>Rol</span><select value={role} onChange={e => setRole(e.target.value as 'member' | 'admin')}><option value="member">Miembro: usa el buscador</option><option value="admin">Administrador: también gestiona usuarios</option></select></label>
          <p className="helper">Se generará una contraseña temporal; la persona deberá cambiarla al entrar por primera vez.</p>
          <button className="btn primary" disabled={busy === 'create'}>{busy === 'create' ? <Loader2 size={16} className="spin" /> : <UserPlus size={16} />}Crear usuario</button>
        </form>
      </section>
      <AccountPanel />
    </div>
  </div>;
}

export function AccountPanel() {
  const [done, setDone] = useState(false), [key, setKey] = useState(0);
  return <section className="panel">
    <div className="panel-header"><div><span className="section-eyebrow">TU CUENTA</span><h2>Cambiar contraseña</h2></div><ShieldCheck size={21} className="mint-text" /></div>
    <div className="account-form">{done && <p className="mint-text" role="status">Contraseña actualizada. Se cerraron tus sesiones en otros dispositivos.</p>}<ChangePasswordForm key={key} onDone={() => {setDone(true); setKey(k => k + 1);}} /></div>
  </section>;
}
