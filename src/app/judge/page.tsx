import { t } from '@/lib/strings';

export default function JudgeNoToken() {
  return (
    <main className="judge">
      <div className="judge-msg">{t.judge.invalidLink}</div>
    </main>
  );
}
