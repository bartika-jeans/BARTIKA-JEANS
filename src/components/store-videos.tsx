import type { StoreVideo } from "@/lib/storefront/videos";

/**
 * Videos the owner uploaded. Rendered as plain <video> elements with a poster frame: if a file
 * fails to load the box stays black and the rest of the page is unaffected, which is why nothing
 * here depends on the video being reachable.
 */
export function StoreVideos({ videos, title }: { videos: StoreVideo[]; title: string }) {
  if (!videos.length) return null;
  return (
    <section className="mx-auto mt-10 max-w-6xl px-4">
      <h2 className="text-xl font-black text-emerald-950">{title}</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {videos.map((video) => (
          <figure
            key={video.id}
            className="overflow-hidden rounded-2xl border border-[var(--bartika-line)] bg-white shadow-sm"
          >
            <video
              src={video.videoUrl}
              poster={video.posterUrl || undefined}
              controls
              playsInline
              preload="metadata"
              className="aspect-[4/5] w-full bg-black object-cover"
            />
            <figcaption className="p-3 text-sm font-bold text-emerald-950">{video.title}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
