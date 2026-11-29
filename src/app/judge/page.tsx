import { t } from '@/lib/strings';

export default function JudgeNoToken() {
  return (
    <main className="j">
      <div className="j-empty">
        <h2>{t.judge.title}</h2>
        <p>{t.judge.invalidLink}</p>
      </div>
    </main>
  );
}
