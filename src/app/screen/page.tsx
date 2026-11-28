import ScreenApp from '@/components/screen/ScreenApp';

export const dynamic = 'force-dynamic';

export default async function ScreenPage({ searchParams }: { searchParams: Promise<{ embed?: string }> }) {
  const sp = await searchParams;
  return <ScreenApp embedded={sp.embed === '1'} />;
}
