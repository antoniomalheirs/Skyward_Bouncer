import Game from '@/components/Game';
import { Analytics } from "@vercel/analytics/next"

export default function Home() {
  return (
    <main className="min-h-screen bg-slate-900">
      <Analytics />
      <Game />
    </main>
  );
}
