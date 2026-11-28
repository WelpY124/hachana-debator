import JudgeApp from '@/components/judge/JudgeApp';

export const dynamic = 'force-dynamic';

export default async function JudgePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <JudgeApp token={token} />;
}
