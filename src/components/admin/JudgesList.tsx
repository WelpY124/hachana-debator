'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useNow } from '@/lib/client';
import { t } from '@/lib/strings';
import { formatTime } from '../shared';
import { useAdmin } from './AdminApp';

const ONLINE_MS = 40_000;

export function JudgeLinkBox() {
  const { judgeUrl } = useAdmin();
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!judgeUrl.startsWith('http')) return;
    QRCode.toDataURL(judgeUrl, { margin: 0, width: 336, errorCorrectionLevel: 'M' })
      .then(setQr)
      .catch(() => setQr(''));
  }, [judgeUrl]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(judgeUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      prompt(t.admin.judgeLink, judgeUrl);
    }
  };
  return (
    <div className="stack">
      <p className="muted small">{t.admin.judgeLinkScan}</p>
      <div className="row" style={{ alignItems: 'flex-start', gap: '1rem' }}>
        {qr && <img className="qr" src={qr} alt="QR" />}
        <div className="stack grow" style={{ minWidth: 200 }}>
          <div className="linkbox">{judgeUrl}</div>
          <div>
            <button className="small" onClick={copy}>
              {copied ? t.common.copied : t.common.copy}
            </button>
          </div>
          <div className="hint">{t.admin.judgeLinkNote}</div>
        </div>
      </div>
    </div>
  );
}

/** Compact read-only status for the run panel's side column. */
export function JudgesMini() {
  const { snap, openJudges } = useAdmin();
  const now = useNow(5000);
  const { judges, ballots } = snap;
  const liveMatch = snap.state.live.matchId;
  const online = judges.filter((j) => now - j.lastSeen < ONLINE_MS).length;
  return (
    <div className="card">
      <div className="card-title">
        {t.admin.judges}
        <span className="spacer" />
        <span className="faint num">
          {online}/{judges.length}
        </span>
      </div>
      {judges.length === 0 ? (
        <div className="stack tight">
          <p className="muted small">{t.admin.noJudges}</p>
          <div>
            <button className="small" onClick={openJudges}>
              {t.admin.connectJudges}
            </button>
          </div>
        </div>
      ) : (
        <div className="judge-mini">
          {judges.map((j) => {
            const isOnline = now - j.lastSeen < ONLINE_MS;
            const sent = liveMatch && ballots[j.id];
            return (
              <div key={j.id} className="jm">
                <span className={`dot ${isOnline ? 'ok' : ''}`} title={isOnline ? t.admin.onlineNow : `${t.admin.lastSeen}: ${formatTime(j.lastSeen)}`} />
                <span className="grow">{j.name}</span>
                {liveMatch && <span className={sent ? 'small' : 'small faint'}>{sent ? '✓' : t.admin.notSent}</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Full list with rename / remove (settings). */
export default function JudgesList() {
  const { snap, act } = useAdmin();
  const now = useNow(5000);
  const { judges } = snap;
  if (judges.length === 0) return <p className="muted small">{t.admin.noJudges}</p>;
  return (
    <div>
      {judges.map((j) => {
        const online = now - j.lastSeen < ONLINE_MS;
        return (
          <div key={j.id} className="list-row">
            <span className={`dot ${online ? 'ok' : ''}`} />
            <span className="grow">{j.name}</span>
            <span className="tiny faint">{online ? t.admin.onlineNow : `${t.admin.lastSeen} ${formatTime(j.lastSeen)}`}</span>
            <button
              className="small ghost"
              onClick={() => {
                const name = prompt(t.admin.rename, j.name);
                if (name && name.trim() && name !== j.name) void act({ type: 'renameJudge', judgeId: j.id, name });
              }}
            >
              {t.admin.rename}
            </button>
            <button className="small danger" onClick={() => confirm(t.admin.confirmRemoveJudge) && act({ type: 'removeJudge', judgeId: j.id })}>
              {t.admin.removeJudge}
            </button>
          </div>
        );
      })}
    </div>
  );
}
