import { IslandMark } from '@/components/site/island-mark';
import { Button } from '@/components/ui/button';

/**
 * Écran de message simple (404, 403…).
 *
 * @param {{ title: string, body: string, backLabel: string, backHref?: string }} props
 */
export function MessageView({ title, body, backLabel, backHref = '/' }) {
  return (
    <main className="flex min-h-dvh flex-1 items-center justify-center px-5 py-16">
      <div className="w-full max-w-md text-center">
        <IslandMark className="mx-auto size-20" />
        <h1 className="mt-6 text-3xl font-extrabold tracking-tight text-lagoon-deep">{title}</h1>
        <p className="mt-3 leading-relaxed text-mist">{body}</p>
        <Button href={backHref} variant="secondary" className="mt-8">
          {backLabel}
        </Button>
      </div>
    </main>
  );
}
