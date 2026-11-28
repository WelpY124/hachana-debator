'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { AdminSnapshot } from '@/lib/types';
import type { AdminAction } from '@/lib/actions';
import { buildBracket, type Bracket } from '@/lib/bracket';
import { unlockAudio, usePoll } from '@/lib/client';
import { t } from '@/lib/strings';
import { Toast } from '../shared';
import ControlPanel from './ControlPanel';
import SettingsPanel from './SettingsPanel';

interface AdminCtx {
  snap: AdminSnapshot;
  bracket: Bracket;
  act: (a: AdminAction) => Promise<boolean>;
  apply: (s: AdminSnapshot) => void;
  notify: (msg: string, bad?: boolean) => void;
  judgeUrl: string;
}

const Ctx = createContext<AdminCtx | null>(null);
export const useAdmin = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAdmin outside provider');
  return c;
};

type Resp = AdminSnapshot & { error?: string; unchanged?: boolean };

export default function AdminApp() {
  const { data, setData, status, online, refresh } = usePoll<Resp>(() => '/api/admin', { interval: 1000 });
  const [tab, setTab] = useState<'control' | 'settings'>('control');
  const [toast, setToast] = useState<{ msg: string; bad?: boolean; id: number } | null>(null);
  const [origin, setOrigin] = useState('');

  useEffect(() => {
    setOrigin(window.location.origin);
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), toast.bad ? 5000 : 2200);
    return () => clearTimeout(id);
  }, [toast]);

  const notify = useCallback((msg: string, bad?: boolean) => setToast({ msg, bad, id: Date.now() }), []);

  const act = useCallback(
    async (a: AdminAction) => {
      try {
        const res = await fetch('/api/admin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(a),
        });
        const j = await res.json();
        if (!res.ok) {
          if (res.status === 401) refresh();
          notify(t.admin.errorPrefix + (j.error ?? res.status), true);
          return false;
        }
        setData(j);
        return true;
      } catch (e) {
        notify(t.admin.errorPrefix + String((e as Error).message), true);
        return false;
      }
    },
    [notify, refresh, setData],
  );

  const snap = data && !data.error ? (data as AdminSnapshot) : null;
  const bracket = useMemo(() => (snap ? buildBracket(snap.state) : null), [snap]);

  if (status === 401) return <Login onDone={refresh} />;
  if (!snap || !bracket) return <div className="judge-msg">{t.common.loading}</div>;

  const judgeUrl = `${origin}/judge/${snap.state.judgeToken}`;
  const ctx: AdminCtx = { snap, bracket, act, apply: setData, notify, judgeUrl };
  const accent = { '--accent': snap.state.settings.accentColor } as CSSProperties;

  return (
    <Ctx.Provider value={ctx}>
      <div className="admin" style={accent}>
        <header className="admin-header">
          <h1>
            {snap.state.settings.eventName} · {t.admin.title}
          </h1>
          <nav className="tabs">
            <button className={tab === 'control' ? 'active' : ''} onClick={() => setTab('control')}>
              {t.admin.tabControl}
            </button>
            <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>
              {t.admin.tabSettings}
            </button>
          </nav>
          <span className="spacer" />
          <span className={`dot ${online ? 'ok' : 'bad'}`} title={online ? t.common.online : t.common.offline} />
          <a className="btn small" href="/screen" target="_blank" rel="noreferrer">
            {t.admin.openScreen}
          </a>
          <a className="btn small" href={judgeUrl} target="_blank" rel="noreferrer">
            {t.admin.openJudge}
          </a>
          <button
            className="small ghost"
            onClick={async () => {
              await fetch('/api/admin/login', { method: 'DELETE' });
              refresh();
            }}
          >
            {t.admin.logout}
          </button>
        </header>
        <main className="admin-main">
          {!online && <div className="banner bad">{t.common.offline}</div>}
          {snap.warnings.map((w) => (
            <div key={w} className="banner">
              {w}
            </div>
          ))}
          {tab === 'control' ? <ControlPanel /> : <SettingsPanel />}
        </main>
        {toast && <Toast key={toast.id} msg={toast.msg} bad={toast.bad} onDone={() => setToast(null)} />}
      </div>
    </Ctx.Provider>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pw }),
    });
    setBusy(false);
    if (res.ok) onDone();
    else setErr((await res.json().catch(() => ({}))).error ?? 'error');
  };
  return (
    <main className="login">
      <form className="card" onSubmit={submit}>
        <h2>{t.admin.loginTitle}</h2>
        <label className="field">
          {t.admin.password}
          <input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} />
        </label>
        {err && <div className="banner bad small">{err}</div>}
        <button className="primary" disabled={busy || !pw}>
          {t.admin.login}
        </button>
      </form>
    </main>
  );
}
