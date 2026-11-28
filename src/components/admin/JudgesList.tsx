'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useNow } from '@/lib/client';
import { t } from '@/lib/strings';
import { formatTime } from '../shared';
import { useAdmin } from './AdminApp';

export function JudgeLinkBox({ compact = false }: { compact?: boolean }) {
  const { judgeUrl } = useAdmin();
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!judgeUrl.startsWith('http')) return;
    QRCode.toDataURL(judgeUrl, { margin: 0, width: 264, errorCorrectionLevel: 'M' })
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
    <div className="row" style={{ alignItems: 'flex-start', gap: '1rem' }}>
      {qr && <img className="qr" src={qr} alt="QR" style={compact ? { width: 110, height: 110 } : undefined} />}
      <div className="col grow">
        <div className="small muted">{t.admin.judgeLink}</div>
        <div className="linkbox">{judgeUrl}</div>
        <div className="row">
          <button className="small" onClick={copy}>
            {copied ? t.common.copied : t.common.copy}
          </button>
        </div>
        <div className="tiny muted">{t.admin.judgeLinkNote}</div>
      </div>
    </div>
  );
}

export default function JudgesList() {
  const { snap, act } = useAdmin();
  const now = useNow(5000);
  const { judges, ballots } = snap;
  const liveMatch = snap.state.live.matchId;
  if (judges.length === 0) return <p className="muted small">{t.admin.noJudges}</p>;
  return (
    <div className="col" style={{ gap: 0 }}>
      {judges.map((j) => {
        const online = now - j.lastSeen < 40_000;
        const sent = liveMatch && ballots[j.id];
        return (
          <div key={j.id} className="list-row">
            <span className={`dot ${online ? 'ok' : ''}`} title={online ? t.admin.onlineNow : `${t.admin.lastSeen}: ${formatTime(j.lastSeen)}`} />
            <span className="grow">{j.name}</span>
            {liveMatch && <span className={`pill ${sent ? 'ok' : ''}`}>{sent ? '✓' : t.admin.notSent}</span>}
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
