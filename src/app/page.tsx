import Link from 'next/link';
import { t } from '@/lib/strings';

export default function Home() {
  return (
    <main className="login">
      <div className="card center">
        <h1>{t.appName}</h1>
        <Link className="btn" href="/screen">
          {t.admin.openScreen}
        </Link>
        <Link className="btn" href="/admin">
          {t.admin.title}
        </Link>
        <p className="muted small">{t.admin.judgeLinkNote}</p>
      </div>
    </main>
  );
}
